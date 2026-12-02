import { Logo } from "@/components/Logo";

/** Mostrato subito quando si apre la chat, mentre conversazioni e macchine arrivano dal server. */
export default function Caricamento() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3" aria-busy="true" aria-label="Caricamento">
      <div className="animate-pulse"><Logo size={56} /></div>
      <div className="text-sm text-slate-600">Caricamento…</div>
    </div>
  );
}
