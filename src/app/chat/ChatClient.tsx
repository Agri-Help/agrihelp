"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { TestoAI } from "@/components/TestoAI";
import { useVisorePagina } from "@/components/VisorePagina";
import { PaginaDrive } from "@/components/PaginaDrive";
import { fotogrammiDaVideo, riduciFoto } from "@/lib/immagini";
import type { Conversazione, Macchina, Messaggio, Profilo } from "@/lib/tipi";
import SceltaMacchina, { etichettaMacchina, stessaMacchina, tipoDi, type MacchinaScelta } from "./SceltaMacchina";
import Targhetta from "./Targhetta";

const CHIAVE_MACCHINA = "agridiag-macchina";

// Foto per messaggio (un video diventa alcuni fotogrammi)
const MAX_FOTO = 4;

/** Dalla riga salvata in "macchine" alla macchina scelta nella chat (con matricola e anno se ci sono). */
function daRiga(m: Macchina): MacchinaScelta {
  return { marca: m.marca, modello: m.modello, ...(m.matricola ? { matricola: m.matricola } : {}), ...(m.anno ? { anno: m.anno } : {}) };
}

type Props = {
  profilo: Profilo;
  macchine: Macchina[];
  conversazioniIniziali: Conversazione[];
  telefonoTecnico: string;
};

// Riconoscimento vocale del browser (Chrome/Android, Safari/iPhone)
type Riconoscimento = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

export default function ChatClient({ profilo, macchine: macchineIniziali, conversazioniIniziali, telefonoTecnico }: Props) {
  const [macchine, setMacchine] = useState(macchineIniziali);
  const [conversazioni, setConversazioni] = useState(conversazioniIniziali);
  const [attiva, setAttiva] = useState<Conversazione | null>(null);
  const [messaggi, setMessaggi] = useState<Messaggio[]>([]);
  const [macchina, setMacchina] = useState<MacchinaScelta | null>(macchine.length === 1 ? daRiga(macchine[0]) : null);
  const [sceltaAperta, setSceltaAperta] = useState(false);
  const [testo, setTesto] = useState("");
  const [foto, setFoto] = useState<string[]>([]);
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState("");
  const [menu, setMenu] = useState(false);
  const [ascolto, setAscolto] = useState(false);
  const [parla, setParla] = useState<string | null>(null);
  const fondo = useRef<HTMLDivElement>(null);
  const riconoscimento = useRef<Riconoscimento | null>(null);
  const testoPrimaDettatura = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);
  const galleriaInput = useRef<HTMLInputElement>(null);
  const [sceltaFoto, setSceltaFoto] = useState(false);
  const [leggoVideo, setLeggoVideo] = useState(false);
  const targhettaInput = useRef<HTMLInputElement>(null);
  const [fotoTarghetta, setFotoTarghetta] = useState<File | null>(null);

  const tecnicoCapo = profilo.ruolo === "admin";
  const areaTesto = useRef<HTMLTextAreaElement>(null);

  // Macchine già usate (le più recenti prima): servono come "Recenti" nella scelta
  const recenti: MacchinaScelta[] = [];
  for (const m of [...macchine].reverse()) {
    const x = daRiga(m);
    if (!recenti.some((r) => stessaMacchina(r, x))) recenti.push(x);
  }

  // Ricorda l'ultima macchina scelta su questo telefono
  useEffect(() => {
    try {
      const salvata = localStorage.getItem(CHIAVE_MACCHINA);
      if (salvata) setMacchina(JSON.parse(salvata));
    } catch {}
  }, []);

  /** Apre la fotocamera per la targhetta (o il QR) della macchina. */
  function inquadraTarghetta() {
    setSceltaAperta(false);
    setSceltaFoto(false);
    targhettaInput.current?.click();
  }

  function scegliMacchina(m: MacchinaScelta | null) {
    setMacchina(m);
    setSceltaAperta(false);
    setFotoTarghetta(null);
    try {
      if (m) localStorage.setItem(CHIAVE_MACCHINA, JSON.stringify(m));
      else localStorage.removeItem(CHIAVE_MACCHINA);
    } catch {}
  }

  // Il campo di scrittura cresce con il testo, come in Claude
  useEffect(() => {
    const t = areaTesto.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, 200) + "px";
  }, [testo]);

  useEffect(() => {
    fondo.current?.scrollIntoView({ behavior: "smooth" });
  }, [messaggi, invio]);

  const apri = useCallback(async (c: Conversazione) => {
    setMenu(false);
    setErrore("");
    setAttiva(c);
    setMessaggi([]);
    const m = macchine.find((x) => x.id === c.macchina_id);
    setMacchina(m ? daRiga(m) : null);
    const r = await fetch(`/api/conversazioni/${c.id}`);
    if (r.ok) {
      const d = await r.json();
      setAttiva(d.conversazione);
      setMessaggi(d.messaggi);
    }
  }, [macchine]);

  // Quando il caso è dal tecnico, controlla ogni 20 secondi se ha risposto
  useEffect(() => {
    if (!attiva || attiva.stato !== "al_tecnico") return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/conversazioni/${attiva.id}`);
      if (!r.ok) return;
      const d = await r.json();
      setMessaggi((prima) => (d.messaggi.length !== prima.length ? d.messaggi : prima));
      setAttiva(d.conversazione);
    }, 20000);
    return () => clearInterval(t);
  }, [attiva]);

  function nuova() {
    setMenu(false);
    try {
      const salvata = localStorage.getItem(CHIAVE_MACCHINA);
      setMacchina(salvata ? JSON.parse(salvata) : null);
    } catch {}
    setAttiva(null);
    setMessaggi([]);
    setErrore("");
    setTesto("");
    setFoto([]);
  }

  async function invia() {
    if (invio) return;
    const t = testo.trim();
    if (!t && !foto.length) return;
    fermaDettatura();
    setErrore("");
    setInvio(true);
    const provvisorio: Messaggio = {
      id: "tmp-" + Date.now(),
      conversazione_id: attiva?.id || "",
      ruolo: "cliente",
      testo: t,
      foto: [],
      fotoUrl: foto,
      fonti: [],
      creato_il: new Date().toISOString(),
    };
    setMessaggi((m) => [...m, provvisorio]);
    const fotoDaInviare = foto;
    setTesto("");
    setFoto([]);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversazioneId: attiva?.id || null, macchina, testo: t, foto: fotoDaInviare }),
      });
      const d = await r.json();
      if (!r.ok) {
        setMessaggi((m) => m.filter((x) => x.id !== provvisorio.id));
        setTesto(t);
        setFoto(fotoDaInviare);
        setErrore(d.messaggio || d.errore || "Qualcosa non ha funzionato. Riprova.");
        return;
      }
      setAttiva(d.conversazione);
      setMessaggi(d.messaggi);
      if (d.macchina && !macchine.some((x) => x.id === d.macchina.id)) setMacchine((l) => [...l, d.macchina]);
      setConversazioni((lista) => [d.conversazione, ...lista.filter((c) => c.id !== d.conversazione.id)]);
    } catch {
      setMessaggi((m) => m.filter((x) => x.id !== provvisorio.id));
      setTesto(t);
      setFoto(fotoDaInviare);
      setErrore("Connessione assente. Controlla il segnale e riprova.");
    } finally {
      setInvio(false);
    }
  }

  async function chiamaTecnico() {
    if (!attiva) return;
    if (!confirm("Vuoi passare questo caso al tecnico responsabile?")) return;
    const r = await fetch(`/api/conversazioni/${attiva.id}/tecnico`, { method: "POST" });
    if (r.ok) apri(attiva);
  }

  async function aggiungiFoto(files: FileList | null) {
    if (!files) return;
    setErrore("");
    const nuove: string[] = [];
    for (const f of Array.from(files)) {
      const posti = MAX_FOTO - foto.length - nuove.length;
      if (posti <= 0) break;
      if (f.type.startsWith("video/")) {
        setLeggoVideo(true);
        try {
          nuove.push(...(await fotogrammiDaVideo(f, posti)));
        } catch {
          setErrore("Non riesco a leggere questo video. Prova con una foto o un video più corto.");
        } finally {
          setLeggoVideo(false);
        }
        continue;
      }
      try {
        nuove.push(await riduciFoto(f));
      } catch {
        setErrore("Non riesco a leggere questa foto.");
      }
    }
    setFoto((p) => [...p, ...nuove].slice(0, MAX_FOTO));
  }

  function avviaDettatura() {
    const W = window as unknown as { SpeechRecognition?: new () => Riconoscimento; webkitSpeechRecognition?: new () => Riconoscimento };
    const Classe = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!Classe) {
      setErrore("Questo telefono non supporta la dettatura qui. Usa il microfono della tastiera per dettare.");
      return;
    }
    const r = new Classe();
    r.lang = "it-IT";
    r.interimResults = true;
    r.continuous = true;
    testoPrimaDettatura.current = testo ? testo.trimEnd() + " " : "";
    let finale = "";
    r.onresult = (e) => {
      let provvisorio = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finale += res[0].transcript + " ";
        else provvisorio += res[0].transcript;
      }
      setTesto(testoPrimaDettatura.current + finale + provvisorio);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed") setErrore("Permetti l'uso del microfono nelle impostazioni del browser.");
    };
    r.onend = () => setAscolto(false);
    riconoscimento.current = r;
    r.start();
    setAscolto(true);
  }

  function fermaDettatura() {
    riconoscimento.current?.stop();
    riconoscimento.current = null;
    setAscolto(false);
  }

  function leggiAdAltaVoce(m: Messaggio) {
    if (!("speechSynthesis" in window)) return;
    if (parla === m.id) {
      speechSynthesis.cancel();
      setParla(null);
      return;
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(m.testo.replace(/[*#📖]/g, "").replace(/\(\s*pag\.[^)]*\)/g, ""));
    u.lang = "it-IT";
    u.onend = () => setParla(null);
    setParla(m.id);
    speechSynthesis.speak(u);
  }

  const pronto = !!(testo.trim() || foto.length) && !invio;
  const tipo = tipoDi(macchina);

  return (
    <div className="mx-auto flex h-dvh max-w-2xl flex-col bg-fondo">
      {/* Intestazione, come in Claude: menu, titolo, nuova chat */}
      <header className="flex items-center gap-2 px-2 py-2 pt-[max(.5rem,env(safe-area-inset-top))]">
        <button onClick={() => setMenu(true)} className="rounded-full p-2 text-navy active:bg-tenue" aria-label="Chat recenti">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h10M4 17h16" /></svg>
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="truncate font-semibold leading-tight">{attiva ? attiva.titolo : "AgriDiag"}</div>
        </div>
        <button onClick={nuova} className="rounded-full p-2 text-navy active:bg-tenue" aria-label="Nuova chat">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
        </button>
      </header>

      {/* Stato del caso */}
      {attiva?.stato === "al_tecnico" && (
        <div className="mx-3 mb-1 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>🧑‍🔧 Caso passato al tecnico responsabile: la risposta arriverà qui.</span>
          {telefonoTecnico && !tecnicoCapo && (
            <a href={`tel:${telefonoTecnico}`} className="ml-auto shrink-0 font-semibold underline">
              Chiama
            </a>
          )}
        </div>
      )}

      {/* Messaggi */}
      <main className="flex-1 overflow-y-auto px-4 py-3">
        {!attiva && messaggi.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-4 pb-10 text-center">
            <Logo size={64} />
            <button
              onClick={() => setSceltaAperta(true)}
              className="flex max-w-full items-center gap-2 rounded-full border border-bordo bg-carta px-4 py-2 shadow-sm active:bg-tenue"
            >
              <span>🚜</span>
              <span className="min-w-0 truncate font-medium">{macchina ? etichettaMacchina(macchina) : "Scegli la macchina"}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-slate-500"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <p className="-mt-2 text-sm text-slate-500">
              {macchina
                ? [tipo || "Macchina su cui lavori", macchina.matricola && `matr. ${macchina.matricola}`, macchina.anno].filter(Boolean).join(" · ")
                : "Tocca per scegliere su cosa lavori"}
            </p>
            <button onClick={inquadraTarghetta} className="flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium text-petrolio active:bg-tenue">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" /><rect x="7" y="8" width="10" height="8" rx="1" /></svg>
              Inquadra targhetta o QR
            </button>
          </div>
        )}

        <div className="flex flex-col gap-4">
          {messaggi.map((m) => (
            <Bolla key={m.id} m={m} parla={parla === m.id} onLeggi={() => leggiAdAltaVoce(m)} />
          ))}
          {invio && (
            <div className="flex items-center gap-2 text-slate-600">
              <Logo size={24} />
              <span className="inline-flex gap-1 text-xs">
                <span className="animate-bounce">●</span>
                <span className="animate-bounce [animation-delay:.15s]">●</span>
                <span className="animate-bounce [animation-delay:.3s]">●</span>
              </span>
              <span className="text-sm">Sto controllando i manuali…</span>
            </div>
          )}
          <div ref={fondo} />
        </div>

        {!tecnicoCapo && attiva && attiva.stato === "aperta" && messaggi.length > 1 && !invio && (
          <div className="mt-5 flex justify-center">
            <button onClick={chiamaTecnico} className="bottone-secondario text-sm">
              🧑‍🔧 Passa il caso al tecnico responsabile
            </button>
          </div>
        )}
      </main>

      {/* Barra di scrittura, come quella di Claude */}
      <footer className="px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-1">
        {errore && <p className="mb-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errore}</p>}
        <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { aggiungiFoto(e.target.files); e.target.value = ""; }} />
        <input ref={targhettaInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setFotoTarghetta(f); e.target.value = ""; }} />
        <input ref={galleriaInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { aggiungiFoto(e.target.files); e.target.value = ""; }} />
        <div className="rounded-[26px] border border-bordo bg-carta px-2 pb-2 pt-1 shadow-[0_2px_12px_rgba(20,41,74,.08)]">
          {foto.length > 0 && (
            <div className="flex gap-2 px-2 pb-1 pt-2">
              {foto.map((f, i) => (
                <div key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f} alt="" className="h-16 w-16 rounded-xl object-cover" />
                  <button
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-navy text-[10px] text-white"
                    onClick={() => setFoto((p) => p.filter((_, j) => j !== i))}
                    aria-label="Togli foto"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={areaTesto}
            className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-2.5 text-base text-navy outline-none placeholder:text-slate-500"
            rows={1}
            placeholder={ascolto ? "Ti ascolto… parla pure" : "Scrivi ad AgriDiag"}
            value={testo}
            onChange={(e) => setTesto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                invia();
              }
            }}
          />
          <div className="flex items-center gap-1.5">
            <div className="relative">
              <button
                onClick={() => setSceltaFoto((x) => !x)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-bordo text-navy active:bg-tenue disabled:opacity-40"
                aria-label="Aggiungi foto o video"
                disabled={foto.length >= MAX_FOTO || leggoVideo}
              >
                {leggoVideo ? (
                  <span className="text-sm">⏳</span>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                )}
              </button>
              {sceltaFoto && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setSceltaFoto(false)} />
                  <div className="absolute bottom-11 left-0 z-20 w-60 overflow-hidden rounded-2xl bg-carta text-sm shadow-lg ring-1 ring-bordo">
                    <button className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-tenue" onClick={() => { setSceltaFoto(false); fileInput.current?.click(); }}>
                      📷 Scatta una foto
                    </button>
                    <button className="flex w-full items-center gap-3 border-t border-bordo px-4 py-3 text-left active:bg-tenue" onClick={() => { setSceltaFoto(false); galleriaInput.current?.click(); }}>
                      🖼️ Dalla galleria (foto o video)
                    </button>
                    <button className="flex w-full items-center gap-3 border-t border-bordo px-4 py-3 text-left active:bg-tenue" onClick={inquadraTarghetta}>
                      🏷️ Inquadra targhetta o QR
                    </button>
                  </div>
                </>
              )}
            </div>
            <button
              onClick={() => setSceltaAperta(true)}
              className="flex h-9 min-w-0 items-center gap-1.5 rounded-full border border-bordo px-3 text-sm text-navy active:bg-tenue"
              aria-label="Scegli la macchina"
            >
              <span>🚜</span>
              <span className="min-w-0 truncate">{macchina ? macchina.modello : "Macchina"}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-slate-500"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <div className="flex-1" />
            <button
              onClick={ascolto ? fermaDettatura : avviaDettatura}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${ascolto ? "animate-pulse bg-rosso text-white" : "text-navy active:bg-tenue"}`}
              aria-label={ascolto ? "Ferma la dettatura" : "Detta"}
            >
              {ascolto ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
              )}
            </button>
            <button
              onClick={invia}
              disabled={!pronto}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-petrolio text-white disabled:bg-tenue disabled:text-slate-400"
              aria-label="Invia"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          </div>
        </div>
      </footer>

      {sceltaAperta && (
        <SceltaMacchina scelta={macchina} recenti={recenti} onScegli={scegliMacchina} onChiudi={() => setSceltaAperta(false)} onTarghetta={inquadraTarghetta} />
      )}
      {fotoTarghetta && (
        <Targhetta key={fotoTarghetta.name + fotoTarghetta.lastModified} file={fotoTarghetta} onUsa={scegliMacchina} onRifai={inquadraTarghetta} onChiudi={() => setFotoTarghetta(null)} />
      )}

      {/* Menu laterale: chat recenti */}
      {menu && (
        <div className="fixed inset-0 z-20 flex" onClick={() => setMenu(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <nav className="relative flex h-full w-80 max-w-[85%] flex-col bg-carta p-4 pt-[max(1rem,env(safe-area-inset-top))]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center gap-2">
              <Logo size={30} />
              <div className="min-w-0 flex-1 truncate font-semibold">{profilo.nome || profilo.email}</div>
            </div>
            <button onClick={nuova} className="bottone mb-4">+ Nuova chat</button>
            <div className="mb-2 text-xs uppercase tracking-wide text-slate-500">Chat recenti</div>
            <div className="flex-1 overflow-y-auto">
              {conversazioni.length === 0 && <p className="text-sm text-slate-600">Nessuna chat ancora.</p>}
              {conversazioni.map((c) => {
                const m = macchine.find((x) => x.id === c.macchina_id);
                return (
                  <button
                    key={c.id}
                    onClick={() => apri(c)}
                    className={`mb-1 block w-full rounded-lg px-3 py-2 text-left ${attiva?.id === c.id ? "bg-tenue" : ""}`}
                  >
                    <div className="truncate text-sm">{c.titolo}</div>
                    <div className="truncate text-xs text-slate-500">
                      {new Date(c.aggiornato_il).toLocaleDateString("it-IT")}
                      {m && ` · ${m.marca} ${m.modello}`}
                      {c.stato === "al_tecnico" && " · 🧑‍🔧 al tecnico"}
                      {c.stato === "risolta" && " · ✅ risolta"}
                    </div>
                  </button>
                );
              })}
            </div>
            {tecnicoCapo && (
              <Link href="/admin" className="bottone-secondario mb-2">⚙️ Pannello tecnico</Link>
            )}
            <form action="/esci" method="post">
              <button className="w-full py-2 text-sm text-slate-600">Esci</button>
            </form>
          </nav>
        </div>
      )}
    </div>
  );
}

function Bolla({ m, parla, onLeggi }: { m: Messaggio; parla: boolean; onLeggi: () => void }) {
  const { apri: apriPagina, visore } = useVisorePagina();
  if (m.ruolo === "sistema") {
    return <div className="mx-auto max-w-[90%] rounded-full bg-tenue px-4 py-1.5 text-center text-xs text-slate-600">{m.testo}</div>;
  }
  const mio = m.ruolo === "cliente";
  const tecnico = m.ruolo === "tecnico";
  return (
    <div className={`flex ${mio ? "justify-end" : ""}`}>
      <div
        className={
          mio
            ? "max-w-[85%] rounded-3xl rounded-br-md bg-tenue px-4 py-2.5"
            : tecnico
              ? "w-full rounded-2xl border border-petrolio/40 bg-petrolio/5 px-4 py-3"
              : "w-full min-w-0 py-1"
        }
      >
        {m.ruolo === "assistente" && <div className="mb-1.5"><Logo size={22} /></div>}
        {tecnico && <div className="mb-1 text-xs font-semibold text-petrolio">🧑‍🔧 Il tecnico</div>}
        {m.fotoUrl && m.fotoUrl.length > 0 && m.ruolo !== "assistente" && (
          <div className="mb-2 flex flex-wrap gap-2">
            {m.fotoUrl.map((u, i) => (
              <a key={i} href={u} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="Foto inviata" className="h-28 w-28 rounded-lg object-cover" />
              </a>
            ))}
          </div>
        )}
        {m.testo && (mio ? <p className="whitespace-pre-wrap">{m.testo}</p> : <TestoAI testo={m.testo} onCitazione={m.ruolo === "assistente" ? apriPagina : undefined} />)}
        {m.ruolo === "assistente" && m.fotoUrl && m.fotoUrl.length > 0 && (
          <div className="mt-3 flex flex-col gap-2">
            {m.fotoUrl.map((u, i) => {
              const pag = ((m.foto || []).filter((p) => !p.startsWith("drive:"))[i] || "").match(/\/(\d+)\.jpg$/)?.[1];
              return (
                <a key={i} href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt={pag ? `Pagina ${pag} del manuale` : "Pagina del manuale"} className="w-full" loading="lazy" />
                  {pag && <div className="bg-black/70 px-2 py-1 text-[11px] text-white/90">📖 pag. {pag} · tocca per ingrandire</div>}
                </a>
              );
            })}
          </div>
        )}
        {m.ruolo === "assistente" && m.foto?.some((p) => p.startsWith("drive:")) && (
          <div className="mt-3 flex flex-col gap-2">
            {m.foto
              .map((p) => p.match(/^drive:([0-9a-f-]{36})\/(\d+)$/i))
              .filter((x): x is RegExpMatchArray => !!x)
              .map((x) => (
                <PaginaDrive
                  key={x[0]}
                  documentoId={x[1]}
                  pagina={Number(x[2])}
                  onApri={() => apriPagina({ titolo: m.fonti?.find((f) => f.pagina === Number(x[2]))?.titolo || "", pagina: Number(x[2]), documentoId: x[1] })}
                />
              ))}
          </div>
        )}
        {m.ruolo === "assistente" && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {m.fonti?.slice(0, 4).map((f, i) =>
              f.fonte === "esperienza" ? (
                <span key={i} className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] text-green-800">🧑‍🔧 Esperienza del tecnico</span>
              ) : (
                <button
                  key={i}
                  type="button"
                  disabled={!f.pagina}
                  onClick={() => f.pagina && apriPagina({ titolo: f.titolo, pagina: f.pagina })}
                  className="rounded-full bg-tenue px-2 py-0.5 text-left text-[11px] text-slate-700 enabled:underline enabled:decoration-dotted enabled:underline-offset-2"
                  title={f.pagina ? "Apri la pagina del manuale" : undefined}
                >
                  📖 {f.titolo}
                  {f.pagina ? `, pag. ${f.pagina}` : ""}
                </button>
              ),
            )}
            <button onClick={onLeggi} className="ml-auto rounded-full px-2 py-0.5 text-sm text-slate-600" aria-label="Leggi ad alta voce">
              {parla ? "⏹" : "🔊"}
            </button>
          </div>
        )}
      </div>
      {visore}
    </div>
  );
}
