"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apriPdfDaDrive, caricaPdfJs } from "@/lib/pdfBrowser";
import { indicizzaPdf } from "@/lib/indicizza";

type PdfDrive = {
  id: string;
  nome: string;
  mb: number;
  percorso: string[];
  link: string;
  documento: string | null;
  titoloApp?: string | null;
  pronto?: boolean;
};
type SoloApp = { id: string; titolo: string; marca: string | null; daDrive: boolean };
type Risposta = { collegato: boolean; email?: string; cartelle?: string[]; pdf?: PdfDrive[]; soloApp?: SoloApp[]; errore?: string };
type Stato = { msg: string; ok?: boolean };

/** Tipo di documento indovinato dal nome del file (poi l'assistente lo controlla). */
function tipoDa(nome: string) {
  const n = nome.toLowerCase();
  if (/bollettin|bulletin|service info|tsb/.test(n)) return "bollettino";
  if (/schem|wiring|elettric|idraulic/.test(n)) return "schema";
  return "manuale";
}

function CopiaEmail({ email }: { email: string }) {
  const [fatto, setFatto] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <b className="break-all font-mono text-sm">{email}</b>
      <button
        type="button"
        className="rounded-full bg-tenue px-3 py-0.5 text-xs"
        onClick={() => navigator.clipboard?.writeText(email).then(() => setFatto(true), () => {})}
      >
        {fatto ? "✓ Copiato" : "Copia"}
      </button>
    </span>
  );
}

/** Raggruppa i PDF come le cartelle di Drive: marca → cartella della macchina → file. */
function albero(pdf: PdfDrive[]) {
  const marche = new Map<string, Map<string, PdfDrive[]>>();
  for (const p of pdf) {
    const marca = p.percorso[0] || "(cartella principale)";
    const cartella = p.percorso.slice(1).join(" / ");
    const m = marche.get(marca) || new Map<string, PdfDrive[]>();
    m.set(cartella, [...(m.get(cartella) || []), p]);
    marche.set(marca, m);
  }
  const ordina = (a: string, b: string) => a.localeCompare(b, "it", { sensitivity: "base" });
  return [...marche.entries()]
    .sort(([a], [b]) => ordina(a, b))
    .map(([marca, cartelle]) => ({
      marca,
      cartelle: [...cartelle.entries()]
        .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : ordina(a, b)))
        .map(([cartella, file]) => ({ cartella, file: file.sort((x, y) => ordina(x.nome, y.nome)) })),
    }));
}

const stato = (p: PdfDrive) => (!p.documento ? "nuovo" : p.pronto ? "ok" : "sistemare");

/**
 * L'archivio dei manuali visto come su Google Drive (marca → macchina → file), con lo stato di ognuno nell'app.
 * Da qui si importano i nuovi (uno per uno o tutti insieme) e si vede cosa c'è nell'app ma non su Drive.
 */
export default function ImportaDrive() {
  const router = useRouter();
  const [dati, setDati] = useState<Risposta | null>(null);
  const [carico, setCarico] = useState(false);
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [stati, setStati] = useState<Record<string, Stato>>({});
  const [lavoro, setLavoro] = useState(false);
  const ferma = useRef(false);
  const [fermando, setFermando] = useState(false);

  async function apri() {
    setCarico(true);
    try {
      const r = await fetch("/api/admin/drive");
      setDati(await r.json());
    } catch {
      setDati({ collegato: true, errore: "Collegamento non riuscito: controlla la rete e riprova" });
    }
    setCarico(false);
  }

  useEffect(() => {
    apri();
  }, []);

  const cambia = (ids: string[], si: boolean) =>
    setScelti((p) => {
      const n = new Set(p);
      ids.forEach((id) => (si ? n.add(id) : n.delete(id)));
      return n;
    });
  const aggiorna = (id: string, s: Stato) => setStati((p) => ({ ...p, [id]: s }));
  const segna = (id: string, campi: Partial<PdfDrive>) =>
    setDati((d) => d && { ...d, pdf: d.pdf?.map((p) => (p.id === id ? { ...p, ...campi } : p)) });

  async function importa(lista: PdfDrive[]) {
    if (!lista.length) return;
    setLavoro(true);
    ferma.current = false;
    setFermando(false);
    const pdfjs = await caricaPdfJs();
    // prima i più piccoli: così in poco tempo entrano tanti manuali, i giganti alla fine
    for (const f of [...lista].sort((a, b) => a.mb - b.mb)) {
      if (ferma.current) break;
      try {
        aggiorna(f.id, { msg: "Apro il PDF da Drive…" });
        const pdf = await apriPdfDaDrive(pdfjs, f.id);
        const msg = await indicizzaPdf(
          pdf,
          {
            titolo: f.nome.replace(/\.pdf$/i, "").replace(/[_]+/g, " "),
            tipo: tipoDa(f.nome),
            marca: f.percorso[0] || "",
            modelli: f.percorso.slice(1).join(" / "),
            link_drive: f.link,
            drive_file_id: f.id,
          },
          false,
          (m) => aggiorna(f.id, { msg: m }),
        );
        await pdf.cleanup();
        aggiorna(f.id, { msg, ok: true });
        segna(f.id, { documento: "nuovo", pronto: msg.includes("già pronto") });
        cambia([f.id], false);
      } catch (err) {
        const m = err instanceof Error ? err.message : "Errore";
        aggiorna(f.id, { msg: m.startsWith("⚠️") ? m : `❌ ${m}`, ok: false });
      }
    }
    setLavoro(false);
    setFermando(false);
    router.refresh();
  }

  /** Manuali di Drive già importati ma rimasti «da riordinare»: categoria dall'assistente, nome e cartelle da Drive. */
  async function sistema(lista: PdfDrive[]) {
    setLavoro(true);
    ferma.current = false;
    for (const f of lista) {
      if (ferma.current || !f.documento) break;
      aggiorna(f.id, { msg: "Scelgo la categoria…" });
      const r = await fetch("/api/admin/manuali", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ azione: "sistema_drive", documento_id: f.documento }),
      }).catch(() => null);
      if (r?.ok) {
        aggiorna(f.id, { msg: "✅ Pronto per l'assistente", ok: true });
        segna(f.id, { pronto: true });
      } else {
        const e = r ? (await r.json().catch(() => ({}))).errore : "rete";
        aggiorna(f.id, { msg: `❌ ${e || "Errore"}`, ok: false });
      }
    }
    setLavoro(false);
    router.refresh();
  }

  if (!dati) {
    return (
      <button className="bottone mt-3" onClick={apri} disabled={carico}>
        {carico ? "Leggo la cartella di Drive…" : "📂 Apri la cartella di Google Drive"}
      </button>
    );
  }

  if (!dati.collegato) {
    return (
      <div className="mt-3 text-sm text-slate-700">
        <p className="font-semibold">Google Drive non è ancora collegato.</p>
        <p className="mt-1">
          Serve una sola volta: crea la «chiave» dell&apos;app su Google Cloud e incollala su Vercel nella variabile{" "}
          <b className="font-mono">GOOGLE_SERVICE_ACCOUNT_JSON</b>, poi Redeploy. I passaggi sono nella guida (sezione «Manuali da Google
          Drive»).
        </p>
      </div>
    );
  }

  const pdf = dati.pdf || [];
  const nuovi = pdf.filter((p) => !p.documento);
  const daSistemare = pdf.filter((p) => stato(p) === "sistemare");
  const pronti = pdf.filter((p) => stato(p) === "ok").length;
  const mbNuovi = Math.round(nuovi.reduce((n, p) => n + p.mb, 0));
  const sceltiLista = nuovi.filter((p) => scelti.has(p.id));
  const mbScelti = Math.round(sceltiLista.reduce((n, p) => n + p.mb, 0));
  const soloApp = dati.soloApp || [];
  const icona = { nuovo: "⚪", sistemare: "🟡", ok: "🟢" } as const;

  return (
    <div className="mt-3 flex flex-col gap-3 text-sm">
      {dati.errore && <p className="text-red-700">❌ {dati.errore}</p>}
      {dati.email && (pdf.length === 0 || dati.errore) && (
        <div className="text-slate-700">
          <p>
            {pdf.length === 0 && !dati.errore ? "Nessun PDF visibile. " : ""}
            Su Google Drive apri la cartella dei manuali → <b>Condividi</b> → incolla questo indirizzo come <b>Lettore</b>:
          </p>
          <div className="mt-1">
            <CopiaEmail email={dati.email} />
          </div>
        </div>
      )}
      {pdf.length > 0 && (
        <>
          <p className="text-slate-700">
            {dati.cartelle?.length ? <>📂 <b>{dati.cartelle.join(", ")}</b>: </> : null}
            {pdf.length} PDF su Drive · 🟢 {pronti} nell&apos;app
            {daSistemare.length > 0 && <> · 🟡 {daSistemare.length} da sistemare</>} · ⚪ {nuovi.length} da importare
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {nuovi.length > 0 && (
              <button className="bottone" disabled={lavoro} onClick={() => importa(nuovi)}>
                ⬇️ Importa tutti i nuovi ({nuovi.length} · {mbNuovi} MB)
              </button>
            )}
            {sceltiLista.length > 0 && (
              <button className="rounded-full bg-tenue px-4 py-2" disabled={lavoro} onClick={() => importa(sceltiLista)}>
                Importa solo i {sceltiLista.length} spuntati ({mbScelti} MB)
              </button>
            )}
            {daSistemare.length > 0 && (
              <button className="rounded-full bg-tenue px-4 py-2" disabled={lavoro} onClick={() => sistema(daSistemare)}>
                🟡 Sistema i {daSistemare.length} da sistemare
              </button>
            )}
            {lavoro ? (
              <button
                className="text-sm text-red-700 underline"
                disabled={fermando}
                onClick={() => {
                  ferma.current = true;
                  setFermando(true);
                }}
              >
                {fermando ? "Mi fermo dopo questo…" : "Ferma"}
              </button>
            ) : (
              <button className="text-sm text-slate-700 underline" disabled={carico} onClick={apri}>
                {carico ? "Aggiorno…" : "Aggiorna da Drive"}
              </button>
            )}
          </div>
          {lavoro && (
            <p className="text-xs text-slate-600">
              Lascia aperta questa pagina finché non finisce: il lavoro lo fa il tuo browser. Si parte dai manuali più piccoli; i manuali
              d&apos;officina da centinaia di MB possono richiedere parecchi minuti l&apos;uno.
            </p>
          )}
          <div className="flex max-h-[36rem] flex-col gap-1 overflow-y-auto rounded-xl border border-bordo p-2">
            {albero(pdf).map(({ marca, cartelle }) => {
              const tutti = cartelle.flatMap((c) => c.file);
              const n = tutti.filter((p) => stato(p) === "ok").length;
              return (
                <details key={marca} open={!!(dati.cartelle?.length && albero(pdf).length <= 3)}>
                  <summary className="cursor-pointer py-1 font-semibold">
                    📁 {marca} <span className="font-normal text-slate-500">({n}/{tutti.length} nell&apos;app)</span>
                  </summary>
                  <div className="ml-4 flex flex-col">
                    {cartelle.map(({ cartella, file }) => {
                      const liberi = file.filter((p) => !p.documento).map((p) => p.id);
                      const righe = (
                        <ul className={cartella ? "ml-5" : ""}>
                          {file.map((p) => (
                            <li key={p.id} className="border-t border-bordo py-1">
                              <label className="flex items-start gap-2">
                                <input
                                  type="checkbox"
                                  className="mt-1"
                                  disabled={lavoro || !!p.documento}
                                  checked={!!p.documento || scelti.has(p.id)}
                                  onChange={(e) => cambia([p.id], e.target.checked)}
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="break-words">
                                    {icona[stato(p)]} 📄 {p.nome}
                                  </span>
                                  <span className="text-slate-500"> · {p.mb} MB</span>
                                  {stati[p.id] && (
                                    <span className={`block ${stati[p.id].ok === false ? "text-red-700" : "text-slate-700"}`}>{stati[p.id].msg}</span>
                                  )}
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      );
                      if (!cartella) return <div key="(file)">{righe}</div>;
                      const pronte = file.filter((p) => stato(p) === "ok").length;
                      return (
                        <details key={cartella}>
                          <summary className="cursor-pointer py-1">
                            <span className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={lavoro || !liberi.length}
                                checked={liberi.length > 0 && liberi.every((id) => scelti.has(id))}
                                onChange={(e) => cambia(liberi, e.target.checked)}
                                onClick={(e) => e.stopPropagation()}
                              />
                              📁 {cartella}{" "}
                              <span className="text-slate-500">
                                ({pronte}/{file.length}){liberi.length ? ` · ${liberi.length} nuovi` : ""}
                              </span>
                            </span>
                          </summary>
                          {righe}
                        </details>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </div>
          <p className="text-xs text-slate-600">
            🟢 nell&apos;app · 🟡 importato, manca la categoria · ⚪ non ancora importato. Nome, marca e macchina li prende dalle cartelle e
            dal nome del file su Drive; l&apos;assistente sceglie solo la categoria. Si salva solo il testo: quando l&apos;assistente cita una
            pagina, l&apos;app la prende al momento da Drive.
          </p>
          {soloApp.length > 0 && (
            <details className="rounded-xl border border-bordo p-2">
              <summary className="cursor-pointer font-semibold">
                Nell&apos;app ma non su Drive ({soloApp.length})
              </summary>
              <p className="mt-1 text-slate-600">
                Questi manuali sono nell&apos;app ma non nella cartella di Drive: quelli caricati dal PC, o tolti da Drive. Per avere tutto
                uguale, metti il PDF su Drive, importalo e poi elimina qui il vecchio (nell&apos;elenco «Manuali sistemati», pulsante
                Elimina).
              </p>
              <ul className="mt-1">
                {soloApp.map((d) => (
                  <li key={d.id} className="border-t border-bordo py-1">
                    {d.daDrive ? "🔸" : "💻"} {d.titolo}
                    {d.marca && <span className="text-slate-500"> · {d.marca}</span>}
                    <span className="text-slate-500"> · {d.daDrive ? "tolto o spostato fuori da Drive" : "caricato dal PC"}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
