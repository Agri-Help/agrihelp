"use client";
import { useEffect, useState } from "react";

/** Disegna nel browser una pagina di un manuale prendendola al momento dal PDF su Google Drive. */
export function usePaginaDrive(documentoId: string | null, pagina: number) {
  const chiave = documentoId ? `${documentoId}/${pagina}` : "";
  const [stato, setStato] = useState<{ chiave: string; url: string | null; errore: string }>({ chiave: "", url: null, errore: "" });
  useEffect(() => {
    if (!documentoId) return;
    let annullato = false;
    let url: string | null = null;
    const k = `${documentoId}/${pagina}`;
    const larghezza = Math.min(2400, Math.max(1200, Math.round(window.innerWidth * (window.devicePixelRatio || 1))));
    import("@/lib/pdfBrowser")
      .then((m) => m.disegnaPaginaDaDrive(documentoId, pagina, larghezza))
      .then(
        (u) => {
          url = u;
          if (annullato) URL.revokeObjectURL(u);
          else setStato({ chiave: k, url: u, errore: "" });
        },
        (e) => !annullato && setStato({ chiave: k, url: null, errore: e instanceof Error ? e.message : "pagina non disponibile" }),
      );
    return () => {
      annullato = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [documentoId, pagina]);
  // risultato solo se riguarda la pagina richiesta adesso (mai quello di una pagina precedente)
  return stato.chiave && stato.chiave === chiave ? { url: stato.url, errore: stato.errore } : { url: null, errore: "" };
}

/** Pagina di manuale mostrata sotto la risposta dell'assistente (presa da Drive). Toccandola si apre grande. */
export function PaginaDrive({ documentoId, pagina, onApri }: { documentoId: string; pagina: number; onApri: () => void }) {
  const { url, errore } = usePaginaDrive(documentoId, pagina);
  return (
    <button type="button" onClick={onApri} className="block w-full overflow-hidden rounded-lg border border-bordo bg-white text-left">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={`Pagina ${pagina} del manuale`} className="w-full" />
      ) : (
        <div className="flex h-40 items-center justify-center px-4 text-center text-sm text-slate-500">
          {errore ? `Pagina ${pagina} non disponibile: ${errore}` : `Apro la pagina ${pagina} da Google Drive…`}
        </div>
      )}
      <div className="bg-black/70 px-2 py-1 text-[11px] text-white/90">📖 pag. {pagina} · tocca per ingrandire</div>
    </button>
  );
}
