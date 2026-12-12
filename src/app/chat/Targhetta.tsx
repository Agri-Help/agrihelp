"use client";
import { useEffect, useState } from "react";
import { MARCHE_NOTE } from "@/lib/categorie";
import { leggiQr, riduciFoto } from "@/lib/immagini";
import type { MacchinaScelta } from "./SceltaMacchina";

type Letta = {
  letta: boolean;
  marca: string;
  modello: string;
  inElenco: boolean;
  tipo: string;
  matricola: string;
  anno: string;
  testo: string;
  qr: string;
  dubbi: string;
};

type Props = {
  file: File;
  onUsa: (m: MacchinaScelta) => void;
  onRifai: () => void;
  onChiudi: () => void;
};

/** Pannello dal basso: legge la foto della targhetta (o del QR) e fa confermare marca, modello, matricola e anno. */
export default function Targhetta({ file, onUsa, onRifai, onChiudi }: Props) {
  const [anteprima, setAnteprima] = useState("");
  const [fase, setFase] = useState<"leggo" | "letto" | "errore">("leggo");
  const [errore, setErrore] = useState("");
  const [letta, setLetta] = useState<Letta | null>(null);
  const [marca, setMarca] = useState("");
  const [modello, setModello] = useState("");
  const [matricola, setMatricola] = useState("");
  const [anno, setAnno] = useState("");

  useEffect(() => {
    let annullato = false;
    (async () => {
      try {
        // più grande delle foto normali: i caratteri della matricola sono piccoli
        const foto = await riduciFoto(file, 2000, 0.88);
        if (annullato) return;
        setAnteprima(foto);
        const qr = await leggiQr(foto).catch(() => "");
        const r = await fetch("/api/targhetta", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ foto, qr }),
        });
        const d = await r.json();
        if (annullato) return;
        if (!r.ok) throw new Error(d.errore || "Non riesco a leggere la targhetta.");
        setLetta(d);
        setMarca(d.marca);
        setModello(d.modello);
        setMatricola(d.matricola);
        setAnno(d.anno);
        setFase("letto");
      } catch (e) {
        if (annullato) return;
        setErrore(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Connessione assente. Controlla il segnale e riprova.");
        setFase("errore");
      }
    })();
    return () => {
      annullato = true;
    };
  }, [file]);

  const pronta = !!(marca.trim() && modello.trim());

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center" onClick={onChiudi}>
      <div className="absolute inset-0 bg-black/40" />
      <div
        className="relative flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-3xl bg-carta pb-[env(safe-area-inset-bottom)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Targhetta della macchina"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-300" />
        <div className="flex items-center gap-2 px-4 pb-2 pt-3">
          <div className="flex-1 text-lg font-semibold">
            {fase === "leggo" ? "Leggo la targhetta…" : fase === "errore" ? "Targhetta non letta" : letta?.letta ? "Ecco la macchina" : "Non trovo la targhetta"}
          </div>
          <button onClick={onChiudi} className="rounded-full p-2 text-slate-500" aria-label="Chiudi">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {anteprima && (
            <div className="relative mb-3 overflow-hidden rounded-2xl bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={anteprima} alt="Foto della targhetta" className={`max-h-48 w-full object-contain ${fase === "leggo" ? "opacity-70" : ""}`} />
              {fase === "leggo" && <div className="absolute inset-x-0 top-0 h-1 animate-[scansione_1.6s_ease-in-out_infinite] bg-petrolio shadow-[0_0_12px_rgba(13,110,98,.9)]" />}
              {letta?.qr && (
                <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] text-white">▦ QR letto</span>
              )}
            </div>
          )}

          {fase === "leggo" && <p className="text-sm text-slate-600">Cerco marca, modello, matricola e anno. Ci vuole qualche secondo.</p>}

          {fase === "errore" && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errore}</p>}

          {fase === "letto" && letta && (
            <>
              {!letta.letta && (
                <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Non vedo una targhetta leggibile. Rifai la foto più da vicino, dritta e senza riflessi, oppure scrivi i dati qui sotto.
                </p>
              )}
              {letta.letta && (
                <div className="mb-3 flex items-center gap-2 text-sm">
                  {letta.inElenco ? (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-green-800">✓ {letta.tipo} delle nostre macchine</span>
                  ) : (
                    <span className="rounded-full bg-tenue px-2 py-0.5 text-slate-700">Macchina non nel nostro elenco</span>
                  )}
                </div>
              )}
              {letta.dubbi && <p className="mb-3 rounded-xl bg-tenue px-3 py-2 text-sm text-slate-700">⚠️ {letta.dubbi}</p>}

              <form
                className="grid grid-cols-2 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pronta) return;
                  onUsa({
                    marca: marca.trim(),
                    modello: modello.trim(),
                    ...(matricola.trim() ? { matricola: matricola.trim().toUpperCase() } : {}),
                    ...(/^\d{4}$/.test(anno.trim()) ? { anno: Number(anno.trim()) } : {}),
                  });
                }}
              >
                <label className="col-span-1 text-xs text-slate-500">
                  Marca
                  <input className="campo-input mt-0.5" list="marche-targhetta" value={marca} onChange={(e) => setMarca(e.target.value)} />
                </label>
                <label className="col-span-1 text-xs text-slate-500">
                  Modello
                  <input className="campo-input mt-0.5" value={modello} onChange={(e) => setModello(e.target.value)} />
                </label>
                <label className="col-span-2 text-xs text-slate-500">
                  Matricola
                  <input className="campo-input mt-0.5 font-mono" value={matricola} onChange={(e) => setMatricola(e.target.value)} autoCapitalize="characters" />
                </label>
                <label className="col-span-1 text-xs text-slate-500">
                  Anno
                  <input className="campo-input mt-0.5" inputMode="numeric" maxLength={4} value={anno} onChange={(e) => setAnno(e.target.value.replace(/\D/g, ""))} />
                </label>
                <datalist id="marche-targhetta">
                  {MARCHE_NOTE.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                <button className="bottone col-span-2 mt-2" disabled={!pronta}>
                  Lavoro su questa macchina
                </button>
              </form>
              {letta.testo && <p className="mt-3 text-xs text-slate-500">Letto sulla targhetta: {letta.testo}</p>}
            </>
          )}

          {fase !== "leggo" && (
            <button type="button" onClick={onRifai} className="bottone-secondario mt-3 w-full">
              📷 Rifai la foto
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
