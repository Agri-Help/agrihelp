"use client";
import { useState } from "react";
import { creaLinkAccesso } from "../../azioni";

/** Crea un link di accesso da copiare e mandare al cliente (WhatsApp, SMS…). */
export default function LinkAccesso({ id }: { id: string }) {
  const [link, setLink] = useState("");
  const [errore, setErrore] = useState("");
  const [attesa, setAttesa] = useState(false);
  const [copiato, setCopiato] = useState(false);

  async function crea() {
    setAttesa(true);
    setErrore("");
    setCopiato(false);
    const r = await creaLinkAccesso(id);
    setAttesa(false);
    if (r.link) setLink(r.link);
    else setErrore(r.errore || "Errore");
  }

  async function copia() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiato(true);
    } catch {
      setErrore("Non riesco a copiare: seleziona il link e copialo a mano.");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="bottone-secondario" onClick={crea} disabled={attesa}>
        {attesa ? "Creo il link…" : "🔗 Crea link di accesso da mandare su WhatsApp"}
      </button>
      {link && (
        <>
          <textarea readOnly className="campo-input text-xs" rows={3} value={link} onFocus={(e) => e.target.select()} />
          <button type="button" className="bottone" onClick={copia}>{copiato ? "✅ Copiato" : "Copia link"}</button>
          <p className="text-xs text-slate-600">
            Il cliente lo apre dal telefono ed entra subito. Vale una sola volta e scade dopo qualche ora. Non aprirlo tu,
            altrimenti entri col suo account e il link non vale più.
          </p>
        </>
      )}
      {errore && <p className="text-sm text-red-700">{errore}</p>}
    </div>
  );
}
