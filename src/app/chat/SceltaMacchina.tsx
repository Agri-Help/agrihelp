"use client";
import { useMemo, useState } from "react";
import { MACCHINE_NOTE, MARCHE_NOTE, tipoMacchina } from "@/lib/categorie";

/** La macchina su cui si sta lavorando: marca e modello (dall'elenco, scritti a mano o letti dalla targhetta). */
export type MacchinaScelta = { marca: string; modello: string; matricola?: string; anno?: number };

export function etichettaMacchina(m: MacchinaScelta) {
  return `${m.marca} ${m.modello}`.trim();
}

export function stessaMacchina(a: MacchinaScelta | null, b: MacchinaScelta | null) {
  if (!a || !b) return a === b;
  return (
    a.marca.toLowerCase() === b.marca.toLowerCase() &&
    a.modello.toLowerCase() === b.modello.toLowerCase() &&
    (a.matricola || "").toUpperCase() === (b.matricola || "").toUpperCase()
  );
}

type Props = {
  scelta: MacchinaScelta | null;
  recenti: MacchinaScelta[];
  onScegli: (m: MacchinaScelta | null) => void;
  onChiudi: () => void;
  onTarghetta: () => void;
};

/** Pannello dal basso per scegliere la macchina: cerca, recenti, elenco per marca, "altra macchina". */
export default function SceltaMacchina({ scelta, recenti, onScegli, onChiudi, onTarghetta }: Props) {
  const [cerca, setCerca] = useState("");
  const [altra, setAltra] = useState(false);
  const [marca, setMarca] = useState("");
  const [modello, setModello] = useState("");

  const filtro = cerca.trim().toLowerCase();
  const perMarca = useMemo(() => {
    const out: { marca: string; righe: { modello: string; tipo: string }[] }[] = [];
    for (const m of MARCHE_NOTE) {
      const righe = MACCHINE_NOTE.filter(([x, tipo, mod]) => x === m && (!filtro || `${x} ${mod} ${tipo}`.toLowerCase().includes(filtro))).map(
        ([, tipo, mod]) => ({ modello: mod, tipo }),
      );
      if (righe.length) out.push({ marca: m, righe });
    }
    return out;
  }, [filtro]);

  const recentiFiltrati = recenti.filter((r) => !filtro || `${etichettaMacchina(r)} ${r.matricola || ""}`.toLowerCase().includes(filtro)).slice(0, 5);

  function voce(m: MacchinaScelta, tipo?: string) {
    const attiva = stessaMacchina(m, scelta);
    return (
      <button
        key={etichettaMacchina(m) + (m.matricola || "")}
        type="button"
        onClick={() => onScegli(m)}
        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${attiva ? "bg-petrolio/10" : "active:bg-tenue"}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate">{m.modello}</span>
          {(tipo || m.matricola) && (
            <span className="block text-xs text-slate-500">
              {[tipo, m.matricola && `matr. ${m.matricola}`, m.anno].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
        {attiva && <span className="text-petrolio">✓</span>}
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center" onClick={onChiudi}>
      <div className="absolute inset-0 bg-black/40" />
      <div
        className="relative flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-t-3xl bg-carta pb-[env(safe-area-inset-bottom)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Scegli la macchina"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-300" />
        <div className="flex items-center gap-2 px-4 pb-2 pt-3">
          <div className="flex-1 text-lg font-semibold">Su che macchina lavori?</div>
          <button onClick={onChiudi} className="rounded-full p-2 text-slate-500" aria-label="Chiudi">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="px-4 pb-2">
          <button
            type="button"
            onClick={onTarghetta}
            className="mb-2 flex w-full items-center gap-3 rounded-2xl bg-petrolio px-4 py-3 text-left text-white active:bg-petrolio-scuro"
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
              <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
              <rect x="7" y="8" width="10" height="8" rx="1" />
              <path d="M9 11h6M9 13.5h4" />
            </svg>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Inquadra la targhetta</span>
              <span className="block text-xs text-white/80">o il QR della macchina: riconosco modello e matricola</span>
            </span>
          </button>
          <input
            className="campo-input rounded-full py-2.5"
            placeholder="Cerca marca o modello…"
            value={cerca}
            onChange={(e) => setCerca(e.target.value)}
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {!filtro && (
            <button
              type="button"
              onClick={() => onScegli(null)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${!scelta ? "bg-petrolio/10" : "active:bg-tenue"}`}
            >
              <span className="flex-1 text-slate-700">Nessuna macchina (domanda generica)</span>
              {!scelta && <span className="text-petrolio">✓</span>}
            </button>
          )}

          {recentiFiltrati.length > 0 && (
            <>
              <div className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Recenti</div>
              {recentiFiltrati.map((r) => (
                voce(r, r.marca)
              ))}
            </>
          )}

          {perMarca.map((g) => (
            <div key={g.marca}>
              <div className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.marca}</div>
              {g.righe.map((r) => (
                voce({ marca: g.marca, modello: r.modello }, r.tipo)
              ))}
            </div>
          ))}

          {filtro && perMarca.length === 0 && recentiFiltrati.length === 0 && (
            <p className="px-3 py-3 text-sm text-slate-600">Nessuna macchina dell&apos;elenco corrisponde. Scrivila qui sotto.</p>
          )}

          <div className="mt-3 border-t border-bordo px-1 pt-3">
            {!altra ? (
              <button
                type="button"
                onClick={() => {
                  setAltra(true);
                  const [m, ...resto] = cerca.trim().split(/\s+/);
                  if (m) {
                    setMarca(m);
                    setModello(resto.join(" "));
                  }
                }}
                className="w-full rounded-xl px-3 py-2.5 text-left font-medium text-petrolio"
              >
                + Altra macchina (non in elenco)
              </button>
            ) : (
              <form
                className="flex flex-col gap-2 px-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (marca.trim() && modello.trim()) onScegli({ marca: marca.trim(), modello: modello.trim() });
                }}
              >
                <input className="campo-input" list="marche-note-chat" placeholder="Marca (es. John Deere)" value={marca} onChange={(e) => setMarca(e.target.value)} autoFocus />
                <input className="campo-input" placeholder="Modello (es. 6R 155)" value={modello} onChange={(e) => setModello(e.target.value)} />
                <datalist id="marche-note-chat">
                  {MARCHE_NOTE.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                <button className="bottone" disabled={!marca.trim() || !modello.trim()}>
                  Usa questa macchina
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tipo della macchina dall'elenco (es. "Trattore"), vuoto se non è in elenco. */
export function tipoDi(m: MacchinaScelta | null) {
  return m ? tipoMacchina(m.marca, m.modello) : "";
}
