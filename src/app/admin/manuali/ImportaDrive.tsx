"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apriPdfDaDrive, caricaPdfJs } from "@/lib/pdfBrowser";
import { indicizzaPdf } from "@/lib/indicizza";

type PdfDrive = { id: string; nome: string; mb: number; percorso: string[]; link: string; documento: string | null };
type Risposta = { collegato: boolean; email?: string; cartelle?: string[]; pdf?: PdfDrive[]; errore?: string };
type Stato = { msg: string; ok?: boolean };

/** Tipo di documento indovinato dal nome del file (poi l'assistente lo controlla). */
function tipoDa(nome: string) {
  const n = nome.toLowerCase();
  if (/bollettin|bulletin|service info|tsb/.test(n)) return "bollettino";
  if (/schem|wiring|elettric|idraulic/.test(n)) return "schema";
  if (/officina|service|workshop|riparazion/.test(n)) return "officina";
  return "manuale";
}

/** Tipi di macchina che si possono scrivere davanti al modello nel nome della cartella. */
const TIPI_MACCHINA =
  /^(trattore|telescopico|pala( gommata| compatta)?|escavatore|miniescavatore|seminatrice|barra di semina|erpice( rotante)?|aratro|coltivatore|botte|irroratrice|spandiconcime|rotopressa|pressa|fasciatore|fasciatrice|impagliatrice|voltafieno|andanatore( a tappeto)?|falciacondizionatrice|falciatrice|livella|benna( trinciatrice)?|semovente|motore|tosaerba|tramoggia( frontale)?|telematica|diagnosi)\s+/i;

/** Modello dalla cartella: "Seminatrice Optima F" → "Optima F" (il tipo serve solo a chi guarda Drive). */
function modelloDa(cartella: string | undefined) {
  const c = (cartella || "").trim();
  const m = c.replace(TIPI_MACCHINA, "").trim();
  return m || c;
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

/** Importa i manuali direttamente dalla cartella di Google Drive condivisa con l'app. */
export default function ImportaDrive() {
  const router = useRouter();
  const [dati, setDati] = useState<Risposta | null>(null);
  const [carico, setCarico] = useState(false);
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [conImmagini, setConImmagini] = useState(true);
  const [stati, setStati] = useState<Record<string, Stato>>({});
  const [lavoro, setLavoro] = useState(false);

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

  const cambia = (ids: string[], si: boolean) =>
    setScelti((p) => {
      const n = new Set(p);
      ids.forEach((id) => (si ? n.add(id) : n.delete(id)));
      return n;
    });

  async function importa() {
    const lista = (dati?.pdf || []).filter((p) => scelti.has(p.id) && !p.documento);
    if (!lista.length) return;
    setLavoro(true);
    const pdfjs = await caricaPdfJs();
    for (const f of lista) {
      const aggiorna = (s: Stato) => setStati((p) => ({ ...p, [f.id]: s }));
      try {
        aggiorna({ msg: "Apro il PDF da Drive…" });
        const pdf = await apriPdfDaDrive(pdfjs, f.id);
        const msg = await indicizzaPdf(
          pdf,
          {
            titolo: f.nome.replace(/\.pdf$/i, "").replace(/[_]+/g, " "),
            tipo: tipoDa(f.nome),
            marca: f.percorso[0] || "",
            modelli: modelloDa(f.percorso[1]),
            link_drive: f.link,
            drive_file_id: f.id,
          },
          conImmagini,
          (m) => aggiorna({ msg: m }),
        );
        await pdf.cleanup();
        aggiorna({ msg, ok: true });
        setDati((d) => d && { ...d, pdf: d.pdf?.map((p) => (p.id === f.id ? { ...p, documento: "nuovo" } : p)) });
        cambia([f.id], false);
      } catch (err) {
        const m = err instanceof Error ? err.message : "Errore";
        aggiorna({ msg: m.startsWith("⚠️") ? m : `❌ ${m}`, ok: false });
      }
    }
    setLavoro(false);
    router.refresh();
  }

  if (!dati) {
    return (
      <button className="bottone mt-3" onClick={apri} disabled={carico}>
        {carico ? "Leggo la cartella…" : "📂 Apri la cartella di Google Drive"}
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
  const daImportare = pdf.filter((p) => !p.documento);
  const gruppi = new Map<string, PdfDrive[]>();
  for (const p of pdf) {
    const g = p.percorso[0] || "Senza sottocartella";
    gruppi.set(g, [...(gruppi.get(g) || []), p]);
  }
  const sceltiLista = daImportare.filter((p) => scelti.has(p.id));
  const mb = sceltiLista.reduce((n, p) => n + p.mb, 0);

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
          <p className="text-slate-600">
            {dati.cartelle?.length ? <>Cartella: <b>{dati.cartelle.join(", ")}</b> · </> : null}
            {pdf.length} PDF, {pdf.length - daImportare.length} già nell&apos;app. Scegli quali importare: la sottocartella diventa la
            marca, l&apos;assistente propone il resto.
          </p>
          <div className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto rounded-xl border border-bordo p-2">
            {[...gruppi.entries()].map(([gruppo, lista]) => {
              const liberi = lista.filter((p) => !p.documento).map((p) => p.id);
              const tutti = liberi.length > 0 && liberi.every((id) => scelti.has(id));
              return (
                <div key={gruppo}>
                  <label className="flex items-center gap-2 font-semibold">
                    <input type="checkbox" disabled={lavoro || !liberi.length} checked={tutti} onChange={(e) => cambia(liberi, e.target.checked)} />
                    {gruppo} <span className="font-normal text-slate-500">({lista.length})</span>
                  </label>
                  <ul className="ml-6">
                    {lista.map((p) => (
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
                            <span className="break-words">{p.nome}</span>
                            <span className="text-slate-500">
                              {" "}· {p.mb} MB{p.percorso.length > 1 ? ` · ${p.percorso.slice(1).join(" / ")}` : ""}
                              {p.documento && " · ✓ già nell'app"}
                            </span>
                            {stati[p.id] && (
                              <span className={`block ${stati[p.id].ok === false ? "text-red-700" : "text-slate-700"}`}>{stati[p.id].msg}</span>
                            )}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <fieldset className="flex flex-col gap-1">
            <label className="flex items-center gap-2">
              <input type="radio" name="drive-contenuto" checked={conImmagini} disabled={lavoro} onChange={() => setConImmagini(true)} />
              Testo e immagini delle pagine (l&apos;assistente mostra la pagina citata; più lento)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="drive-contenuto" checked={!conImmagini} disabled={lavoro} onChange={() => setConImmagini(false)} />
              Solo testo (veloce, occupa poco spazio)
            </label>
          </fieldset>
          {conImmagini && (
            <p className="text-xs text-slate-600">
              Le immagini occupano circa 0,15 MB a pagina (un manuale da 300 pagine ≈ 45 MB). Il piano gratuito di Supabase ha 1 GB: bastano
              circa 30-40 manuali con immagini, quindi scegli quelli che usi di più.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className="bottone" disabled={lavoro || !sceltiLista.length} onClick={importa}>
              {lavoro ? "Sto importando…" : `Importa ${sceltiLista.length || ""} PDF${mb ? ` (${Math.round(mb)} MB)` : ""}`}
            </button>
            <button className="text-sm text-slate-700 underline" disabled={lavoro || carico} onClick={apri}>
              {carico ? "Aggiorno…" : "Aggiorna elenco"}
            </button>
          </div>
          {lavoro && <p className="text-xs text-slate-600">Lascia aperta questa pagina finché non finisce: il lavoro lo fa il tuo browser.</p>}
        </>
      )}
    </div>
  );
}
