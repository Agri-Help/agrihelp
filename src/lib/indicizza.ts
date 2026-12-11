"use client";
import { entro, riassuntoImmagini, salvaTutteLeImmagini, type DocPdf } from "@/lib/pdfBrowser";

export type DatiManuale = {
  titolo: string;
  tipo: string;
  categoria?: string;
  marca?: string;
  modelli?: string;
  link_drive?: string;
  drive_file_id?: string;
};

/**
 * Legge il testo di un PDF già aperto pagina per pagina e lo salva nell'app (e, se chiesto, le immagini delle pagine).
 * Poi chiede all'assistente la proposta di nome e categoria. Restituisce il messaggio finale da mostrare.
 */
export async function indicizzaPdf(pdf: DocPdf, dati: DatiManuale, conImmagini: boolean, stato: (msg: string) => void): Promise<string> {
  const totale = pdf.numPages;
  let id: string | null = null;
  let lotto: { pagina: number; testo: string }[] = [];
  let caratteri = 0;
  const salva = async () => {
    if (!lotto.length) return;
    const r = await fetch("/api/admin/manuali", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ azione: "pagine", documento_id: id, pagine: lotto }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).errore || "errore nel salvataggio");
    lotto = [];
  };

  for (let n = 1; n <= totale; n++) {
    if (n % 5 === 1) stato(`Leggo pagina ${n} di ${totale}…`);
    const pagina = await entro(pdf.getPage(n), 90000, `pagina ${n}: non riesco a leggerla (rete lenta?)`);
    const contenuto = await entro(pagina.getTextContent(), 90000, `pagina ${n}: non riesco a leggerla (rete lenta?)`);
    const testo = contenuto.items
      .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
      .join("")
      .replace(/[ \t]+/g, " ")
      .trim();
    pagina.cleanup();
    caratteri += testo.length;
    lotto.push({ pagina: n, testo });

    // dopo le prime pagine controlla che il PDF abbia testo, poi crea il documento
    if (!id && n === Math.min(60, totale)) {
      if (caratteri < n * 30) {
        throw new Error("⚠️ Sembra un PDF scansionato (solo immagini): non contiene testo da leggere. Serve una versione con testo.");
      }
      const crea = await fetch("/api/admin/manuali", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ azione: "crea", ...dati, pagine: totale }),
      });
      const j = await crea.json();
      if (!j.id) throw new Error(j.errore || "errore");
      id = j.id;
    }
    if (id && lotto.length >= 25) {
      stato(`Salvo fino a pagina ${n} di ${totale}…`);
      await salva();
    }
  }
  await salva();
  let notaImmagini = "";
  if (conImmagini && id) {
    const r = await salvaTutteLeImmagini(pdf, id, stato);
    notaImmagini = ` ${riassuntoImmagini(r)}.`;
  }
  stato(`✅ Fatto (${totale} pagine).${notaImmagini} Preparo la proposta di nome e categoria…`);
  if (dati.drive_file_id) {
    // da Drive: nome, marca e modello vengono dalle cartelle; l'assistente sceglie solo la categoria e il manuale è subito pronto
    const s = await fetch("/api/admin/manuali", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ azione: "sistema_drive", documento_id: id }),
    }).catch(() => null);
    return s?.ok
      ? `✅ Fatto (${totale} pagine), già pronto per l'assistente.`
      : `✅ Fatto (${totale} pagine). Categoria automatica non riuscita: sistemalo in «Da riordinare».`;
  }
  const p = await fetch("/api/admin/manuali", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ azione: "proponi", documento_id: id }),
  }).catch(() => null);
  return p?.ok
    ? `✅ Fatto (${totale} pagine).${notaImmagini} Controlla la proposta in «Da riordinare» e conferma.`
    : `✅ Fatto (${totale} pagine).${notaImmagini} Proposta automatica non riuscita: puoi riprovarla in «Da riordinare».`;
}
