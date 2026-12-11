"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { spazioImmagini, togliImmagini } from "../azioni";

type Manuale = { id: string; titolo: string; suDrive: boolean };

/**
 * Riquadro "Spazio su Supabase": mostra quanto occupano le immagini delle pagine salvate
 * e permette di toglierle, manuale per manuale, dopo una conferma. Niente viene cancellato da solo.
 */
export default function LiberaSpazio({ manuali }: { manuali: Manuale[] }) {
  const router = useRouter();
  const [spazio, setSpazio] = useState<Record<string, { pagine: number; mb: number }> | null>(null);
  const [stato, setStato] = useState<Record<string, string>>({});
  const [lavoro, setLavoro] = useState(false);

  useEffect(() => {
    spazioImmagini(manuali.map((m) => m.id)).then(setSpazio, () => setSpazio({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manuali.map((m) => m.id).join(",")]);

  const totale = spazio ? Object.values(spazio).reduce((n, x) => n + x.mb, 0) : 0;

  async function togli(m: Manuale) {
    const mb = spazio?.[m.id]?.mb;
    const avviso = m.suDrive
      ? `Cancellare le immagini salvate di «${m.titolo}»${mb ? ` (${mb} MB)` : ""}?\n\nIl testo resta e le pagine si continueranno a vedere, prese al momento da Google Drive.`
      : `«${m.titolo}» NON è collegato a Google Drive: senza immagini salvate si vedrà solo il testo delle pagine.\n\nCancellare lo stesso le immagini${mb ? ` (${mb} MB)` : ""}?`;
    if (!confirm(avviso)) return;
    setLavoro(true);
    setStato((s) => ({ ...s, [m.id]: "Cancello…" }));
    try {
      const r = await togliImmagini(m.id);
      setStato((s) => ({ ...s, [m.id]: r.errore ? `❌ ${r.errore}` : `✓ Tolte ${r.tolte} immagini` }));
      router.refresh();
    } catch (e) {
      setStato((s) => ({ ...s, [m.id]: `❌ ${e instanceof Error ? e.message : "errore"}` }));
    }
    setLavoro(false);
  }

  return (
    <div className="scheda">
      <h2 className="font-semibold">🗄️ Spazio su Supabase: immagini delle pagine</h2>
      <p className="mt-1 text-sm text-slate-600">
        Adesso le pagine dei manuali di Google Drive si vedono prendendole al momento da Drive, senza salvarle qui. Queste immagini sono state
        salvate prima e occupano spazio
        {spazio ? <b> (in tutto circa {Math.round(totale)} MB su 1 GB del piano gratuito)</b> : " (sto calcolando…)"}. Puoi toglierle: il
        testo resta e niente viene cancellato senza la tua conferma.
      </p>
      <ul className="mt-2 flex flex-col gap-2">
        {manuali.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              🖼️ {m.titolo}
              {spazio?.[m.id] && <span className="text-slate-500"> · {spazio[m.id].pagine} immagini, {spazio[m.id].mb} MB</span>}
              {!m.suDrive && <span className="text-amber-700"> · non è su Drive</span>}
            </span>
            {stato[m.id] ? (
              <span className="text-slate-600">{stato[m.id]}</span>
            ) : (
              <button className="rounded-full bg-tenue px-3 py-1 text-red-700" disabled={lavoro} onClick={() => togli(m)}>
                Togli le immagini
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
