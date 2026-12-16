/**
 * "Ambito" della ricerca: quali manuali riguardano la macchina su cui si sta lavorando.
 * Serve a non pescare pagine di altre macchine (un tagliaerba, un altro trattore…).
 */
import { MACCHINE_NOTE } from "./categorie";

/** I campi del documento che servono qui (vedi Documento in assistente.ts). */
type Doc = { id: string; titolo: string; categoria?: string | null; marca: string | null; modelli: string | null };

export type Ambito<D extends Doc = Doc> = {
  /** Descrizione della macchina, es. "McCormick X7.624 VT-Drive" */
  nome: string;
  marca: string;
  modello: string;
  /** Manuali proprio di questo modello */
  delModello: D[];
  /** Manuali comuni pertinenti: guida satellitare della marca, manuali generali della marca */
  comuni: D[];
  /** Tutti quelli su cui cercare (delModello + comuni) */
  tutti: D[];
  ids: Set<string>;
};

/** minuscolo, solo lettere e cifre */
const compatta = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const parole = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}.\-]+/u).filter(Boolean);

/**
 * Chiave del modello: la sigla con le cifre (es. "X7.624 VT-Drive" → "x7624", "E55Z" → "e55z"),
 * oppure, se il nome non ha cifre (es. "Optima V"), tutto il nome compattato ("optimav").
 */
export function chiaveModello(modello: string): string {
  const conCifre = parole(modello).find((p) => /\d/.test(p));
  return compatta(conCifre || modello);
}

/** Il testo (modelli o titolo di un manuale) nomina quel modello? */
export function nominaModello(testo: string | null | undefined, chiave: string): boolean {
  if (!testo || chiave.length < 2) return false;
  const w = parole(testo).map(compatta).filter(Boolean);
  // singole parole e gruppi di 2-3 parole vicine ("X7 624", "Optima V", "TF Profi II")
  for (let i = 0; i < w.length; i++) {
    let unito = "";
    for (let j = i; j < Math.min(w.length, i + 3); j++) {
      unito += w[j];
      if (unito === chiave) return true;
      // "x7624" in "x7624vt" sì, ma "x5100" non deve trovare "x51000"
      if (unito.startsWith(chiave) && /\d/.test(chiave) && !/\d/.test(unito[chiave.length])) return true;
    }
  }
  return false;
}

const stessaMarca = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && compatta(a) === compatta(b);

/** Il titolo nomina un altro modello noto della stessa marca? (allora non è un manuale "generale") */
function nominaAltroModello(d: Doc, marca: string, chiave: string) {
  return MACCHINE_NOTE.some(([m, , mod]) => stessaMarca(m, marca) && chiaveModello(mod) !== chiave && nominaModello(d.titolo, chiaveModello(mod)));
}

/**
 * Manuali pertinenti a una macchina (marca + modello).
 * - del modello: stessa marca (o marca non indicata) e il modello compare nei modelli o nel titolo;
 * - comuni: guida satellitare e GPS della stessa marca (o della marca della guida montata),
 *   e manuali generali della marca che non nominano un altro modello.
 */
export function ambitoMacchina<D extends Doc>(
  docs: D[],
  macchina: { marca?: string | null; modello?: string | null; guida_satellitare?: string | null },
): Ambito<D> | null {
  const marca = (macchina.marca || "").trim();
  const modello = (macchina.modello || "").trim();
  if (!modello) return null;
  const chiave = chiaveModello(modello);
  if (chiave.length < 2) return null;
  const guida = (macchina.guida_satellitare || "").toLowerCase();

  const delModello = docs.filter(
    (d) => (!marca || !d.marca || stessaMarca(d.marca, marca)) && (nominaModello(d.modelli, chiave) || nominaModello(d.titolo, chiave)),
  );
  const giaPresi = new Set(delModello.map((d) => d.id));
  const comuni = docs.filter((d) => {
    if (giaPresi.has(d.id)) return false;
    // manuale "generale": nessun modello indicato e il titolo non parla di un altro modello
    const generale = !(d.modelli || "").trim() && !nominaAltroModello(d, marca, chiave);
    if (!generale) return false;
    if (stessaMarca(d.marca, marca)) return true;
    // guida satellitare montata di un'altra marca (es. "Trimble" scritto nella macchina)
    return d.categoria === "guida" && !!d.marca && guida.length > 0 && guida.includes(d.marca.toLowerCase());
  });
  const tutti = [...delModello, ...comuni];
  return { nome: [marca, modello].filter(Boolean).join(" "), marca, modello, delModello, comuni, tutti, ids: new Set(tutti.map((d) => d.id)) };
}

/** Toglie dalle parole da cercare marca e modello (dentro i manuali della macchina non servono e fanno perdere pagine). */
export function senzaMarcaModello(testo: string, ambito: Pick<Ambito, "marca" | "modello">): string {
  const via = new Set([...parole(ambito.marca), ...parole(ambito.modello)].map(compatta).filter(Boolean));
  via.add(compatta(ambito.modello));
  return testo
    .split(/\s+/)
    .filter((w) => w && !via.has(compatta(w)))
    .join(" ");
}
