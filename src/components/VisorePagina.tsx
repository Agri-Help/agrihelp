"use client";
import { useCallback, useEffect, useState } from "react";
import { TestoAI } from "./TestoAI";

export type Citazione = { titolo: string; pagina: number };

type Dati = {
  titolo: string;
  pagina: number;
  pagine: number;
  immagine: string | null;
  testo: string | null;
  conImmagini: boolean;
  linkDrive: string | null;
  admin: boolean;
};

/**
 * Finestra che mostra una pagina di manuale citata dall'assistente:
 * l'immagine della pagina se il manuale ha le immagini, altrimenti il testo di quella pagina.
 */
export function useVisorePagina() {
  const [citazione, setCitazione] = useState<Citazione | null>(null);
  const apri = useCallback((c: Citazione) => setCitazione(c), []);
  const visore = citazione ? <VisorePagina citazione={citazione} onCambia={setCitazione} onChiudi={() => setCitazione(null)} /> : null;
  return { apri, visore };
}

function VisorePagina({ citazione, onCambia, onChiudi }: { citazione: Citazione; onCambia: (c: Citazione) => void; onChiudi: () => void }) {
  const [dati, setDati] = useState<Dati | null>(null);
  const [errore, setErrore] = useState("");
  const [ingrandita, setIngrandita] = useState(false);
  const [soloTesto, setSoloTesto] = useState(false);

  useEffect(() => {
    let annullato = false;
    setDati(null);
    setErrore("");
    setIngrandita(false);
    const q = new URLSearchParams({ titolo: citazione.titolo, pagina: String(citazione.pagina) });
    if (soloTesto) q.set("solo_testo", "1");
    fetch(`/api/pagina?${q}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (annullato) return;
        if (!r.ok) setErrore(d.errore || "Pagina non disponibile.");
        else setDati(d);
      })
      .catch(() => !annullato && setErrore("Connessione assente. Riprova."));
    return () => {
      annullato = true;
    };
  }, [citazione, soloTesto]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onChiudi();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onChiudi]);

  const vai = (n: number) => {
    setSoloTesto(false);
    onCambia({ titolo: dati?.titolo || citazione.titolo, pagina: n });
  };
  const ultima = dati?.pagine || 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/85" role="dialog" aria-modal="true" aria-label="Pagina del manuale">
      <div className="flex items-center gap-2 bg-navy px-3 py-2 text-white">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">📖 {dati?.titolo || citazione.titolo}</div>
          <div className="text-xs text-white/80">
            pag. {citazione.pagina}
            {ultima ? ` di ${ultima}` : ""}
          </div>
        </div>
        <button onClick={onChiudi} className="rounded-full bg-white/15 px-3 py-1.5 text-sm" aria-label="Chiudi">
          ✕ Chiudi
        </button>
      </div>

      <div className="flex-1 overflow-auto" onClick={(e) => e.target === e.currentTarget && onChiudi()}>
        {!dati && !errore && <p className="p-6 text-center text-white/80">Apro la pagina…</p>}
        {errore && <p className="m-4 rounded-lg bg-white p-4 text-center text-slate-700">{errore}</p>}
        {dati?.immagine && (
          <div className={ingrandita ? "w-[220%] max-w-none" : "mx-auto max-w-3xl"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={dati.immagine}
              alt={`${dati.titolo}, pagina ${dati.pagina}`}
              className="w-full bg-white"
              onClick={() => setIngrandita((x) => !x)}
              onError={() => setSoloTesto(true)}
            />
          </div>
        )}
        {dati && !dati.immagine && (
          <div className="mx-auto max-w-3xl p-3">
            <div className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {dati.conImmagini
                ? "L'immagine di questa pagina non c'è: ecco il testo."
                : dati.admin
                  ? "Questo manuale è caricato solo come testo. Per vedere le pagine come immagine: Pannello tecnico → Manuali → 🖼️ Aggiungi immagini."
                  : "Di questo manuale è disponibile solo il testo."}
            </div>
            <pre className="whitespace-pre-wrap rounded-lg bg-white p-4 font-sans text-sm text-slate-800">
              {dati.testo || "Questa pagina non contiene testo leggibile."}
            </pre>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 bg-navy px-3 py-2 text-sm text-white">
        <button className="rounded-full bg-white/15 px-3 py-1.5 disabled:opacity-40" disabled={citazione.pagina <= 1} onClick={() => vai(citazione.pagina - 1)}>
          ◀ pag. {citazione.pagina - 1 || ""}
        </button>
        {dati?.immagine && (
          <button className="rounded-full bg-white/15 px-3 py-1.5" onClick={() => setIngrandita((x) => !x)}>
            {ingrandita ? "🔍 Adatta" : "🔍 Ingrandisci"}
          </button>
        )}
        {dati?.linkDrive && (
          <a className="rounded-full bg-white/15 px-3 py-1.5" href={dati.linkDrive} target="_blank" rel="noreferrer" title={`Su Drive vai a pagina ${citazione.pagina}`}>
            📂 Manuale su Drive
          </a>
        )}
        <button
          className="rounded-full bg-white/15 px-3 py-1.5 disabled:opacity-40"
          disabled={!!ultima && citazione.pagina >= ultima}
          onClick={() => vai(citazione.pagina + 1)}
        >
          pag. {citazione.pagina + 1} ▶
        </button>
      </div>
    </div>
  );
}

/** Testo dell'assistente con citazioni toccabili, da usare nelle pagine server (es. pannello del caso). */
export function TestoAIConPagine({ testo }: { testo: string }) {
  const { apri, visore } = useVisorePagina();
  return (
    <>
      <TestoAI testo={testo} onCitazione={apri} />
      {visore}
    </>
  );
}
