"use client";

export type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
export type DocPdf = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

/**
 * PDF.js completo (versione 6.4.299, "legacy" per i browser meno recenti) con un worker separato:
 * la pagina resta reattiva e le immagini JPEG2000/JBIG2 dei manuali si decodificano.
 * I file in /public/pdfjs vanno aggiornati insieme alla versione di pdfjs-dist.
 * ATTENZIONE: public/pdfjs/pdf.worker.min.mjs ha una piccola modifica fatta a mano. In "_parsedAnnotations"
 * `this.pdfManager.ensureDoc("fieldObjects")` è sostituito da `null`: senza, nei manuali con campi modulo
 * disegnare UNA pagina faceva scaricare da Drive l'intero PDF (anche 140 MB). Va rifatta se si aggiorna pdfjs.
 */
export async function caricaPdfJs(): Promise<PdfJs> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  return pdfjs;
}

/**
 * Apre il PDF leggendo il file a pezzi (1 MB alla volta) invece di caricarlo tutto in memoria:
 * così funzionano anche manuali da centinaia di MB.
 */
export async function apriPdf(pdfjs: PdfJs, f: File): Promise<DocPdf> {
  return apriPdfA(pdfjs, f.size, async (inizio, fine) => new Uint8Array(await f.slice(inizio, fine).arrayBuffer()));
}

const PEZZO_DRIVE = 2 << 20; // il server di riserva manda al massimo pochi MB per volta

type Accesso = { id: string; gettone: string; scade: number; dimensione: number };
const accessi = new Map<string, Promise<Accesso>>();

/**
 * Chiede all'app il gettone per leggere il PDF direttamente da Google (vale meno di un'ora, poi se ne chiede un altro).
 * "indirizzo" dice se è un manuale dell'app (?doc=) o un PDF da importare (?id=, solo admin).
 */
function accessoDiretto(id: string, indirizzo: string, nuovo = false): Promise<Accesso> {
  const chiave = `${indirizzo}${id}`;
  let p = accessi.get(chiave);
  if (!p || nuovo) {
    const q = indirizzo.includes("?doc=") ? `doc=${encodeURIComponent(id)}` : `id=${encodeURIComponent(id)}`;
    p = fetch(`/api/drive/accesso?${q}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.gettone) throw new Error(j.errore || `errore ${r.status}`);
      return j as Accesso;
    });
    p.catch(() => accessi.delete(chiave));
    accessi.set(chiave, p);
  }
  return p.then((a) => (a.scade < Date.now() + 120_000 && !nuovo ? accessoDiretto(id, indirizzo, true) : a));
}

/** Legge un pezzo direttamente da Google Drive (il traffico non passa da Vercel). */
async function pezzoDiretto(id: string, inizio: number, fine: number, indirizzo: string): Promise<{ dati: Uint8Array; totale: number }> {
  let ultimo: unknown;
  for (let tentativo = 0; tentativo < 3; tentativo++) {
    try {
      const a = await accessoDiretto(id, indirizzo, tentativo > 0);
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(a.id)}?alt=media&supportsAllDrives=true`, {
        headers: { authorization: `Bearer ${a.gettone}`, range: `bytes=${inizio}-${fine - 1}` },
        cache: "no-store",
      });
      if (r.status !== 206 && r.status !== 200) throw new Error(`Google Drive: errore ${r.status}`);
      const dati = new Uint8Array(await r.arrayBuffer());
      return { dati: r.status === 200 ? dati.slice(inizio, fine) : dati, totale: a.dimensione };
    } catch (e) {
      ultimo = e;
      await new Promise((ok) => setTimeout(ok, 1000 * (tentativo + 1)));
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("lettura da Drive non riuscita");
}

/**
 * Legge un pezzo (byte da "inizio" a "fine" escluso) di un PDF su Google Drive.
 * Prima prova direttamente da Google; solo se non ci riesce passa dal server dell'app (che consuma traffico Vercel).
 */
async function pezzoDrive(id: string, inizio: number, fine: number, indirizzo = "/api/admin/drive/file?id="): Promise<{ dati: Uint8Array; totale: number }> {
  try {
    return await pezzoDiretto(id, inizio, fine, indirizzo);
  } catch (e) {
    console.warn("Lettura diretta da Drive non riuscita, passo dal server", e);
  }
  const parti: Uint8Array[] = [];
  let totale = 0;
  for (let da = inizio; da < fine; da += PEZZO_DRIVE) {
    const p = await pezzoServer(id, da, Math.min(fine, da + PEZZO_DRIVE), indirizzo);
    parti.push(p.dati);
    totale = p.totale;
  }
  return { dati: unisci(parti), totale };
}

function unisci(parti: Uint8Array[]): Uint8Array {
  if (parti.length === 1) return parti[0];
  const tutto = new Uint8Array(parti.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parti) {
    tutto.set(p, pos);
    pos += p.length;
  }
  return tutto;
}

/** Riserva: legge un pezzo passando dal server dell'app, riprovando se la rete fa i capricci. */
async function pezzoServer(id: string, inizio: number, fine: number, indirizzo: string): Promise<{ dati: Uint8Array; totale: number }> {
  let ultimo: unknown;
  for (let tentativo = 0; tentativo < 4; tentativo++) {
    try {
      const r = await fetch(`${indirizzo}${encodeURIComponent(id)}&da=${inizio}&a=${fine - 1}`);
      if (!r.ok) {
        const m = (await r.json().catch(() => ({}))).errore || `errore ${r.status}`;
        if (r.status < 500) throw Object.assign(new Error(m), { definitivo: true });
        throw new Error(m);
      }
      return { dati: new Uint8Array(await r.arrayBuffer()), totale: Number(r.headers.get("x-dimensione")) || 0 };
    } catch (e) {
      ultimo = e;
      if ((e as { definitivo?: boolean }).definitivo) break;
      await new Promise((ok) => setTimeout(ok, 1500 * (tentativo + 1)));
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("lettura da Drive non riuscita");
}

/** Apre un PDF che sta su Google Drive, scaricandolo a pezzi solo quando servono. */
export async function apriPdfDaDrive(pdfjs: PdfJs, id: string, indirizzo?: string): Promise<DocPdf> {
  const leggi = (inizio: number, fine: number) => pezzoDrive(id, inizio, fine, indirizzo);
  const primo = await leggi(0, 1 << 20);
  const totale = primo.totale || primo.dati.length;
  return apriPdfA(pdfjs, totale, async (inizio, fine) => (await leggi(inizio, fine)).dati, primo.dati.slice(0, Math.min(totale, 1 << 20)));
}

async function apriPdfA(
  pdfjs: PdfJs,
  dimensione: number,
  leggi: (inizio: number, fine: number) => Promise<Uint8Array>,
  iniziale?: Uint8Array,
): Promise<DocPdf> {
  const trasporto = new pdfjs.PDFDataRangeTransport(dimensione, iniziale ?? (await leggi(0, Math.min(dimensione, 1 << 20))));
  trasporto.requestDataRange = (inizio: number, fine: number) => {
    leggi(inizio, fine).then(
      (b) => trasporto.onDataRange(inizio, b),
      (e) => console.error("Lettura PDF non riuscita", inizio, fine, e),
    );
  };
  return pdfjs.getDocument({
    range: trasporto,
    rangeChunkSize: 1 << 20,
    disableAutoFetch: true,
    disableStream: true,
    // decodificatori per immagini JPEG2000/JBIG2, font standard e mappe dei caratteri (copiati da pdfjs-dist 6.4.299)
    wasmUrl: "/pdfjs/wasm/",
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
  } as Parameters<PdfJs["getDocument"]>[0]).promise;
}

/** Rifiuta la promessa se non finisce entro "ms" millisecondi. */
export function entro<T>(p: Promise<T>, ms: number, msg: string, annulla?: () => void): Promise<T> {
  return new Promise((ok, ko) => {
    const t = setTimeout(() => {
      annulla?.();
      ko(new Error(msg));
    }, ms);
    p.then(
      (v) => {
        clearTimeout(t);
        ok(v);
      },
      (e) => {
        clearTimeout(t);
        ko(e);
      },
    );
  });
}

/** Disegna una pagina e la restituisce come JPEG (base64), larga circa 1100 pixel. */
export async function immaginePagina(pdf: DocPdf, n: number): Promise<string> {
  const pagina = await entro(pdf.getPage(n), 30000, `pagina ${n}: non riesco ad aprirla`);
  const base = pagina.getViewport({ scale: 1 });
  const scala = Math.min(2.5, 1100 / Math.max(base.width, 1));
  const vista = pagina.getViewport({ scale: scala });
  const tela = document.createElement("canvas");
  tela.width = Math.round(vista.width);
  tela.height = Math.round(vista.height);
  const ctx = tela.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, tela.width, tela.height);
  const compito = pagina.render({ canvasContext: ctx, viewport: vista, canvas: tela } as Parameters<typeof pagina.render>[0]);
  try {
    await entro(compito.promise, 45000, `pagina ${n}: il disegno non finisce`, () => compito.cancel());
  } catch (e) {
    pagina.cleanup();
    tela.width = tela.height = 0;
    throw e;
  }
  pagina.cleanup();
  const dati = tela.toDataURL("image/jpeg", 0.7);
  tela.width = tela.height = 0;
  return dati.replace(/^data:image\/jpeg;base64,/, "");
}

/** Manda al server l'immagine di una pagina. */
export async function salvaImmagine(documentoId: string, pagina: number, dati: string) {
  const ferma = new AbortController();
  const t = setTimeout(() => ferma.abort(), 60000);
  const r = await fetch("/api/admin/manuali", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ azione: "immagine", documento_id: documentoId, pagina, dati }),
    signal: ferma.signal,
  })
    .catch((e) => {
      throw new Error(e?.name === "AbortError" ? `pagina ${pagina}: invio troppo lento` : `pagina ${pagina}: invio non riuscito`);
    })
    .finally(() => clearTimeout(t));
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).errore || "errore nel salvataggio dell'immagine");
}

export async function segnaConImmagini(documentoId: string) {
  const r = await fetch("/api/admin/manuali", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ azione: "con_immagini", documento_id: documentoId }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).errore || "errore");
}

/**
 * Salva le immagini di tutte le pagine. Una pagina che non si riesce a disegnare viene saltata;
 * se falliscono le prime 5 di fila si ferma (vuol dire che il PDF non si disegna nel browser).
 */
export async function salvaTutteLeImmagini(
  pdf: DocPdf,
  documentoId: string,
  stato: (msg: string) => void,
): Promise<{ salvate: number; saltate: number[]; ultimoErrore: string }> {
  const totale = pdf.numPages;
  const saltate: number[] = [];
  let salvate = 0;
  let ultimoErrore = "";
  for (let n = 1; n <= totale; n++) {
    try {
      stato(`Immagini: disegno pagina ${n} di ${totale}…`);
      const dati = await immaginePagina(pdf, n);
      stato(`Immagini: invio pagina ${n} di ${totale}…`);
      await salvaImmagine(documentoId, n, dati);
      salvate++;
    } catch (e) {
      saltate.push(n);
      ultimoErrore = e instanceof Error ? e.message : String(e);
      console.error("Immagine pagina", n, e);
      if (salvate === 0 && saltate.length >= 5) break;
    }
  }
  if (salvate > 0) await segnaConImmagini(documentoId);
  return { salvate, saltate, ultimoErrore };
}

export function riassuntoImmagini(r: { salvate: number; saltate: number[]; ultimoErrore: string }): string {
  if (!r.salvate) return `❌ Immagini non salvate (${r.ultimoErrore || "errore"}). Il testo è salvato.`;
  if (!r.saltate.length) return `🖼️ ${r.salvate} immagini salvate`;
  const elenco = r.saltate.slice(0, 10).join(", ") + (r.saltate.length > 10 ? "…" : "");
  return `🖼️ ${r.salvate} immagini salvate, ${r.saltate.length} pagine saltate (${elenco})`;
}

// PDF dei manuali già aperti in questa pagina (così cambiare pagina non riapre il manuale)
const aperti = new Map<string, Promise<DocPdf>>();

/** Apre il PDF di un manuale dell'app leggendolo da Google Drive (per chiunque sia collegato all'app). */
export function apriManualeDaDrive(documentoId: string): Promise<DocPdf> {
  let p = aperti.get(documentoId);
  if (!p) {
    p = caricaPdfJs().then((pdfjs) => apriPdfDaDrive(pdfjs, documentoId, "/api/pagina/pdf?doc="));
    p.catch(() => aperti.delete(documentoId));
    aperti.set(documentoId, p);
  }
  return p;
}

/** Disegna una pagina di un manuale preso da Drive e restituisce un indirizzo d'immagine da mostrare. */
export async function disegnaPaginaDaDrive(documentoId: string, n: number, larghezza = 1600): Promise<string> {
  const pdf = await entro(apriManualeDaDrive(documentoId), 60000, "Google Drive non risponde: riprova");
  const pagina = await entro(pdf.getPage(n), 60000, `pagina ${n}: non riesco ad aprirla`);
  const base = pagina.getViewport({ scale: 1 });
  const vista = pagina.getViewport({ scale: Math.min(4, larghezza / Math.max(base.width, 1)) });
  const tela = document.createElement("canvas");
  tela.width = Math.round(vista.width);
  tela.height = Math.round(vista.height);
  const ctx = tela.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, tela.width, tela.height);
  // annotationMode 0 = senza link e campi modulo del PDF (non servono e farebbero leggere tutto il manuale)
  const compito = pagina.render({ canvasContext: ctx, viewport: vista, canvas: tela, annotationMode: 0 } as Parameters<typeof pagina.render>[0]);
  try {
    await entro(compito.promise, 60000, `pagina ${n}: il disegno non finisce`, () => compito.cancel());
  } finally {
    pagina.cleanup();
  }
  const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", 0.85));
  tela.width = tela.height = 0;
  if (!blob) throw new Error(`pagina ${n}: immagine non riuscita`);
  return URL.createObjectURL(blob);
}
