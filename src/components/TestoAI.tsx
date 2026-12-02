import React from "react";

export type ApriCitazione = (c: { titolo: string; pagina: number }) => void;

// Citazioni scritte dall'assistente, es. "📖 Service E55Z, pag. 654" (anche più d'una tra parentesi, separate da ";")
const CITAZIONE = /📖\s*([^📖()\n;]+?),\s*pag(?:g|ina|ine)?\.?\s*(\d+)/gu;

/** Rende toccabili le citazioni dei manuali: aprono la pagina citata. */
function conCitazioni(t: string, k: string, apri?: ApriCitazione): React.ReactNode[] {
  if (!apri || !t.includes("📖")) return [<React.Fragment key={k}>{t}</React.Fragment>];
  const out: React.ReactNode[] = [];
  let da = 0;
  for (const m of t.matchAll(CITAZIONE)) {
    const titolo = m[1].trim();
    const pagina = Number(m[2]);
    if (m.index > da) out.push(<React.Fragment key={k + "t" + da}>{t.slice(da, m.index)}</React.Fragment>);
    out.push(
      <a
        key={k + "c" + m.index}
        href="#"
        role="button"
        onClick={(e) => {
          e.preventDefault();
          apri({ titolo, pagina });
        }}
        className="citazione"
        title="Apri la pagina del manuale"
      >
        {m[0]}
      </a>,
    );
    da = m.index + m[0].length;
  }
  if (da < t.length) out.push(<React.Fragment key={k + "t" + da}>{t.slice(da)}</React.Fragment>);
  return out;
}

/** Mostra il testo dell'assistente con elenchi e grassetti, senza HTML pericoloso. */
function inline(t: string, k: string, apri?: ApriCitazione): React.ReactNode[] {
  const parti = t.split(/(\*\*[^*]+\*\*)/g);
  return parti.flatMap((p, i): React.ReactNode[] =>
    p.startsWith("**") && p.endsWith("**") ? [<strong key={k + i}>{conCitazioni(p.slice(2, -2), k + i + "s", apri)}</strong>] : conCitazioni(p, k + i, apri),
  );
}

/** Con onCitazione le citazioni "📖 Manuale, pag. N" diventano toccabili. */
export function TestoAI({ testo, onCitazione }: { testo: string; onCitazione?: ApriCitazione }) {
  const righe = testo.split("\n");
  const blocchi: React.ReactNode[] = [];
  let lista: { tipo: "ol" | "ul"; voci: string[] } | null = null;
  let paragrafo: string[] = [];

  const chiudiParagrafo = () => {
    if (paragrafo.length) {
      const k = "p" + blocchi.length;
      blocchi.push(<p key={k}>{paragrafo.flatMap((r, i) => (i ? [<br key={k + "b" + i} />, ...inline(r, k + i, onCitazione)] : inline(r, k + i, onCitazione)))}</p>);
      paragrafo = [];
    }
  };
  const chiudiLista = () => {
    if (lista) {
      const k = "l" + blocchi.length;
      const voci = lista.voci.map((v, i) => <li key={k + i}>{inline(v, k + i, onCitazione)}</li>);
      blocchi.push(lista.tipo === "ol" ? <ol key={k}>{voci}</ol> : <ul key={k}>{voci}</ul>);
      lista = null;
    }
  };

  for (const grezza of righe) {
    const r = grezza.trim();
    const num = r.match(/^\d+[.)]\s+(.*)$/);
    const punto = r.match(/^[-•*]\s+(.*)$/);
    const titolo = r.match(/^#{1,4}\s+(.*)$/);
    if (num || punto) {
      chiudiParagrafo();
      const tipo = num ? "ol" : "ul";
      if (lista && lista.tipo !== tipo) chiudiLista();
      if (!lista) lista = { tipo, voci: [] };
      lista.voci.push((num || punto)![1]);
    } else if (!r) {
      chiudiParagrafo();
      chiudiLista();
    } else {
      chiudiLista();
      paragrafo.push(titolo ? `**${titolo[1]}**` : r);
    }
  }
  chiudiParagrafo();
  chiudiLista();
  return <div className="testo-ai">{blocchi}</div>;
}
