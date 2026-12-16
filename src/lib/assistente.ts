import Anthropic from "@anthropic-ai/sdk";
import { leggiIstruzioni } from "@/lib/istruzioni";
import { supabaseAdmin } from "./supabase/server";
import type { Fonte, Macchina, Messaggio, Profilo } from "./tipi";
import { nomeMacchina } from "./tipi";
import { CATEGORIE, nomeCategoria, nomeTipo } from "./categorie";
import { indirizzoSito } from "./sito";
import { idDaLinkDrive } from "./linkDrive";
import { ambitoMacchina, senzaMarcaModello, type Ambito } from "./ambito";

const MODELLO = (process.env.CLAUDE_MODEL || "").trim() || "claude-opus-5-5";
/** Quanto ragiona il modello: low (più veloce), medium, high. Si cambia con CLAUDE_EFFORT su Vercel. */
const SFORZO = ["low", "medium", "high"].includes((process.env.CLAUDE_EFFORT || "").trim()) ? (process.env.CLAUDE_EFFORT || "").trim() : "medium";

/** Chiave Anthropic ripulita (spazi, virgolette, "NOME=" incollati per sbaglio). */
export function chiaveAnthropic(): string {
  return (process.env.ANTHROPIC_API_KEY ?? "")
    .trim()
    .replace(/^[A-Z_]+\s*=\s*/, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

export function clienteAnthropic() {
  return new Anthropic({ apiKey: chiaveAnthropic() });
}

/** Spiega in italiano un errore di Anthropic (per il tecnico e la pagina di controllo). */
export function spiegaErroreAnthropic(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const stato = (e as { status?: number })?.status;
  if (stato === 401 || /api.key|authentication/i.test(msg)) return "chiave Anthropic non valida (ANTHROPIC_API_KEY)";
  if (/credit balance|billing|purchase credits/i.test(msg)) return "credito Anthropic esaurito: ricarica su console.anthropic.com → Billing";
  if (stato === 403) return "la chiave Anthropic non ha i permessi";
  if (stato === 429) return "troppe richieste o limite di spesa raggiunto su Anthropic";
  if (stato === 529 || stato === 503) return "Anthropic è sovraccarico, riprova tra poco";
  return `${stato ?? ""} ${msg}`.trim().slice(0, 300);
}
const NOME_TECNICO = process.env.NOME_TECNICO || "il tecnico";

const ISTRUZIONI = `Sei l'assistente tecnico interno di AgriDiag, lo strumento di lavoro di ${NOME_TECNICO}, tecnico specializzato in guide satellitari (GPS/RTK, sterzo automatico, display, ISOBUS) e macchine agricole (trattori e attrezzi), e dei suoi colleghi tecnici.
Chi ti scrive è un tecnico (${NOME_TECNICO} o un collega), spesso in officina o in campo davanti alla macchina, con poco tempo. Non è un cliente: puoi usare il linguaggio tecnico, i nomi dei componenti, dei menu e delle procedure di officina senza semplificare.

COME RISPONDI
- Sempre in italiano, diretto e concreto, come tra colleghi. Niente saluti né frasi di cortesia: vai subito al punto.
- Se è indicata la macchina su cui sta lavorando, dai per scontato che la domanda riguardi quella.
- Prima capisci il problema: se mancano informazioni importanti (macchina, cosa si vede sul display, codice errore, quando succede, cosa è già stato provato) fai UNA o DUE domande mirate, non un elenco lungo.
- Quando hai abbastanza informazioni, dai passi numerati e concreti da fare subito, dal più semplice al più complesso.
- Se è utile, chiedi una foto (del display, del codice errore, del connettore, della targhetta).
- Guarda con attenzione le foto che ricevi e di' cosa vedi.
- Ricorda la sicurezza solo quando conta davvero (idraulica in pressione, parti in movimento, alta tensione), in una riga.

USA SOLO I MANUALI DELLA MACCHINA GIUSTA
- Gli strumenti di ricerca cercano SOLO nei manuali della macchina su cui si lavora (quella scelta, oppure marca e modello che passi tu negli strumenti), più i manuali comuni pertinenti (guida satellitare e manuali generali della stessa marca). Non usare mai manuali di altre macchine per rispondere.
- Se non c'è una macchina scelta ma il tecnico nomina marca e modello nel messaggio, passa sempre "marca" e "modello" agli strumenti.
- Se per quel modello non c'è nessun manuale, o la ricerca non trova niente, dillo chiaramente all'inizio della risposta (es. "Per il McCormick X6.135 non ho manuali caricati"), poi ragiona dall'esperienza generale senza inventare valori.
- Usa "tutti_i_manuali": true solo se il tecnico chiede espressamente di guardare anche nei manuali di altre macchine; in quel caso di' sempre di quale macchina è il manuale che citi.

USA I MANUALI E L'ESPERIENZA
- Prima di dare indicazioni tecniche specifiche usa lo strumento cerca_manuali, con parole chiave precise (marca, modello, codice errore, componente). Puoi cercare più volte con parole diverse.
- Hai l'elenco dei documenti caricati qui sotto. Se l'utente nomina un manuale o un sistema (es. PSM), o sai quale documento è quello giusto, usa leggi_documento su quel documento: cerca dentro e poi leggi le pagine utili. Per una procedura lunga (installazione, configurazione, calibrazione) leggi le pagine in ordine e guida l'utente un passo alla volta.
- Non dire mai che un'informazione "non c'è" se non hai prima cercato dentro il documento giusto con leggi_documento.
- Per i CODICI ERRORE (es. SPN 204 FMI 14, E-0123, 523312.04, DTC P0101) usa prima cerca_codice, passando più scritture dello stesso codice, perché i manuali li scrivono in modi diversi: per SPN 204 FMI 14 prova per esempio "SPN 204", "204-14", "204.14", "204 14", "000204". Poi, se serve, cerca_manuali con il nome del componente.
- Se trovi l'informazione, citala così: (📖 Titolo del documento, pag. N). Riporta al massimo una o due frasi brevi del manuale: non copiare mai pagine intere.
- IMMAGINI: i documenti segnati "con immagini" hanno le pagine anche come immagine. Quando il disegno aiuta (procedura di smontaggio o sostituzione, posizione di un filtro, di un fusibile o di un connettore, schema, tabella, schermata del display) o l'utente chiede di vedere, usa mostra_pagine con le pagine giuste (al massimo 3), dopo aver trovato con leggi_documento o cerca_manuali quali sono. Le immagini compaiono sotto la tua risposta: se le ricevi, guardale, spiega cosa mostrano e richiama i numeri o le lettere del disegno; se ricevi solo il testo della pagina, spiega a partire da quello e invita a guardare il disegno sotto la risposta. Non mostrare mai capitoli interi né pagine non utili alla domanda.
- Le note "esperienza" sono soluzioni reali di ${NOME_TECNICO}: hanno la precedenza sul manuale generico.
- Se non trovi nulla, dillo con onestà e ragiona dall'esperienza generale, senza inventare codici, valori, coppie di serraggio o procedure.

QUANDO PASSARE IL CASO A ${NOME_TECNICO.toUpperCase()}
Lo strumento passa_al_tecnico c'è solo quando scrive un collega. Usalo quando:
- il collega lo chiede;
- dopo due o tre tentativi il problema non si risolve, o non sei sicuro della risposta;
- serve una licenza/sblocco, un ricambio o una decisione che spetta a ${NOME_TECNICO};
- c'è un rischio per la sicurezza o di danni costosi.
Dopo averlo usato, di' che ${NOME_TECNICO} è stato avvisato e cosa conviene controllare nel frattempo.`;

/** Campi comuni agli strumenti di ricerca: su quale macchina cercare. */
const CAMPI_MACCHINA = {
  marca: { type: "string", description: "Marca della macchina, se non c'è una macchina scelta (es. McCormick, Kverneland)" },
  modello: { type: "string", description: "Modello della macchina, se non c'è una macchina scelta e il tecnico lo ha detto (es. X7.624 VT-Drive)" },
  tutti_i_manuali: {
    type: "boolean",
    description: "true SOLO se il tecnico chiede espressamente di cercare anche nei manuali di altre macchine",
  },
} as const;

const STRUMENTI: Anthropic.Beta.BetaTool[] = [
  {
    name: "cerca_codice",
    description:
      "Cerca un codice errore (o un codice ricambio, una sigla) scritto esattamente così nei manuali e nelle note del tecnico. Restituisce il testo intorno al punto in cui compare, con titolo e pagina. Passa più scritture dello stesso codice.",
    input_schema: {
      type: "object",
      properties: {
        varianti: {
          type: "array",
          items: { type: "string" },
          description: "Scritture diverse dello stesso codice, es. ['SPN 204', '204-14', '204.14', '204 14']",
        },
        ...CAMPI_MACCHINA,
      },
      required: ["varianti"],
      additionalProperties: false,
    },
  },
  {
    name: "cerca_manuali",
    description:
"Cerca nei manuali della macchina su cui si lavora, nei bollettini tecnici e nelle note di esperienza del tecnico. Restituisce brevi estratti con titolo e pagina. Usa parole chiave sul problema: codice errore, nome del componente o del menu (anche in inglese).",
    input_schema: {
      type: "object",
      properties: {
        parole_chiave: { type: "string", description: "Parole chiave separate da spazio, es. 'errore sterzo calibrazione AutoGuide'" },
        ...CAMPI_MACCHINA,
      },
      required: ["parole_chiave"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "leggi_documento",
    description:
      "Lavora dentro UN documento preciso dell'elenco (es. il manuale del PSM). Con 'cerca' trova le pagine di quel documento che parlano dell'argomento; senza 'cerca' legge le pagine indicate. Usalo quando l'utente nomina un manuale, quando sai quale documento è giusto, o per seguire una procedura pagina dopo pagina.",
    input_schema: {
      type: "object",
      properties: {
        documento: { type: "string", description: "Titolo (o parte del titolo) del documento, come nell'elenco dei documenti disponibili" },
        cerca: { type: "string", description: "Parole da cercare dentro il documento (facoltativo)" },
        pagina_da: { type: "integer", description: "Prima pagina da leggere (facoltativo)" },
        pagina_a: { type: "integer", description: "Ultima pagina da leggere, al massimo 5 pagine per volta (facoltativo)" },
        tutti_i_manuali: CAMPI_MACCHINA.tutti_i_manuali,
      },
      required: ["documento"],
      additionalProperties: false,
    },
  },
  {
    name: "mostra_pagine",
    description:
      "Mostra all'utente, sotto la risposta, l'immagine di al massimo 3 pagine di un documento segnato 'con immagini' (disegni, procedure, schemi). Restituisce anche le immagini a te, così puoi descriverle.",
    input_schema: {
      type: "object",
      properties: {
        documento: { type: "string", description: "Titolo del documento, come nell'elenco" },
        pagine: { type: "array", items: { type: "integer" }, description: "Numeri di pagina da mostrare (massimo 3)" },
        tutti_i_manuali: CAMPI_MACCHINA.tutti_i_manuali,
      },
      required: ["documento", "pagine"],
      additionalProperties: false,
    },
  },
  {
    name: "passa_al_tecnico",
    description:
      "Passa il caso al tecnico responsabile, che riceverà un avviso e risponderà nella chat. Da usare per casi difficili, urgenti o su richiesta del collega.",
    input_schema: {
      type: "object",
      properties: {
        motivo: { type: "string", description: "Perché serve il tecnico, in una frase" },
        riepilogo: { type: "string", description: "Riepilogo per il tecnico: macchina, sintomo, codici, cosa è già stato provato" },
        urgente: { type: "boolean", description: "true se la macchina è ferma in campo o c'è un rischio" },
      },
      required: ["motivo", "riepilogo", "urgente"],
      additionalProperties: false,
    },
    strict: true,
  },
];

type RisultatoAssistente = { testo: string; fonti: Fonte[]; passataAlTecnico: boolean; immagini: string[] };

function descriviCliente(p: Profilo, _macchine: Macchina[], macchinaScelta: Macchina | null) {
  const righe = [
    `Chi scrive: ${p.nome || p.email}, ${p.ruolo === "admin" ? `${NOME_TECNICO} in persona (il tecnico responsabile)` : "collega tecnico"}.`,
  ];
  if (macchinaScelta) {
    const m = macchinaScelta;
    righe.push(
      `MACCHINA SU CUI STA LAVORANDO: ${m.tipo && m.tipo !== "macchina" ? `${m.tipo} ` : ""}${nomeMacchina(m)}${m.matricola ? `, matricola ${m.matricola}` : ""}${m.guida_satellitare ? `, guida: ${m.guida_satellitare}` : ""}${m.note ? `, note: ${m.note}` : ""}. Gli strumenti cercano già solo nei manuali di questa macchina: nelle parole chiave non serve ripetere marca e modello.`,
    );
  } else {
    righe.push("Non ha scelto una macchina: se nel messaggio nomina marca e modello, passali agli strumenti (marca, modello); se la domanda dipende dal modello e non lo sai, chiedi marca e modello.");
  }
  return righe.join("\n");
}

/** Parole utili per cercare (senza articoli e preposizioni). */
const PAROLE_VUOTE = new Set(["il", "lo", "la", "le", "gli", "un", "una", "di", "da", "del", "della", "dei", "delle", "per", "con", "come", "che", "non", "sul", "sulla", "nel", "nella", "the", "and", "for", "with", "how", "to", "of", "in", "on", "is"]);
function paroleDiRicerca(testo: string, max = 10): string[] {
  return Array.from(
    new Set(testo.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => (w.length >= 3 || /\d/.test(w)) && !PAROLE_VUOTE.has(w))),
  ).slice(0, max);
}

/** Punteggio di una pagina: quante parole diverse compaiono, poi quante volte. */
function punteggioPagina(testo: string, parole: string[]) {
  const b = testo.toLowerCase();
  let diverse = 0;
  let volte = 0;
  for (const w of parole) {
    const c = b.split(w).length - 1;
    if (c) diverse++;
    volte += Math.min(c, 10);
  }
  return diverse * 100 + volte;
}

/** Su quali manuali cercare: null = tutto l'archivio. */
type Ricerca = { docs: Documento[]; ambito: Ambito<Documento> | null };

/**
 * Decide l'ambito di una chiamata: macchina scelta nella chat, oppure marca/modello passati dall'assistente.
 * Con tutti_i_manuali (solo su richiesta esplicita del tecnico) cerca ovunque.
 */
function ambitoDi(r: Ricerca, input: Record<string, unknown>): Ambito<Documento> | null {
  if (input.tutti_i_manuali === true) return null;
  if (r.ambito) return r.ambito;
  const modello = String(input.modello || "").trim();
  if (!modello) return null;
  return ambitoMacchina(r.docs, { marca: String(input.marca || "").trim(), modello });
}

/** Spiega cosa c'è per quella macchina; se non c'è nessun manuale, lo dice chiaro. */
function avvisoAmbito(a: Ambito<Documento>): string {
  if (!a.tutti.length)
    return `NESSUN MANUALE caricato per ${a.nome} (né manuali comuni della marca). Dillo chiaramente al tecnico all'inizio della risposta. Non usare manuali di altre macchine.`;
  if (!a.delModello.length)
    return `Per ${a.nome} non c'è nessun manuale specifico: ho cercato solo nei manuali comuni della marca (${a.comuni.map((d) => d.titolo).join("; ")}). Dillo chiaramente al tecnico.`;
  return "";
}

/** Righe trovate → testo per l'assistente + fonti. */
type Riga = { fonte: "manuale" | "esperienza"; titolo: string; tipo: string; pagina: number | null; link_drive: string | null; testo: string };
function formattaRighe(righe: Riga[], termini: string[], intestazione = "") {
  const fonti: Fonte[] = righe.map((r) => ({ fonte: r.fonte, titolo: r.titolo, pagina: r.pagina, link_drive: r.link_drive }));
  const testo =
    (intestazione ? intestazione + "\n\n" : "") +
    righe
      .map((r, i) => {
        const dove = r.fonte === "esperienza" ? "ESPERIENZA DEL TECNICO" : `${r.tipo.toUpperCase()} — pag. ${r.pagina}`;
        return `[${i + 1}] ${r.titolo} (${dove})\n${estrattoIntorno(r.testo, termini)}`;
      })
      .join("\n\n");
  return { testo, fonti };
}

/** L'esperienza vale per tutte le macchine se non ha marca, altrimenti solo per quella marca. */
const esperienzaPertinente = (marcaEsp: string | null | undefined, marca: string) =>
  !marca || !marcaEsp || marcaEsp.trim().toLowerCase() === marca.trim().toLowerCase();

async function cercaManuali(r: Ricerca, input: Record<string, unknown>) {
  const ambito = ambitoDi(r, input);
  const parole = String(input.parole_chiave || "");
  if (!ambito) return cercaOvunque(parole, (input.marca as string) || null, input.tutti_i_manuali === true);

  const avviso = avvisoAmbito(ambito);
  // dentro i manuali della macchina marca e modello non servono: farebbero perdere le pagine che non li ripetono
  const termini = paroleDiRicerca(senzaMarcaModello(parole, ambito)) ;
  if (!termini.length) return { testo: "Scrivi qualche parola sul problema (componente, codice, menu).", fonti: [] as Fonte[] };
  const sb = supabaseAdmin();
  const ids = ambito.tutti.map((d) => d.id);
  const perId = new Map(ambito.tutti.map((d) => [d.id, d]));
  const cercaPagine = (sep: string) =>
    sb
      .from("brani")
      .select("documento_id, pagina, testo")
      .in("documento_id", ids)
      .textSearch("tsv", termini.map((w) => `${w}:*`).join(sep), { config: "simple" })
      .limit(200);
  const cercaEsperienze = () =>
    sb
      .from("esperienze")
      .select("titolo, testo, marca")
      .textSearch("tsv", termini.map((w) => `${w}:*`).join(" | "), { config: "simple" })
      .limit(30);

  // prima le pagine con tutte le parole; se sono poche, quelle con almeno una
  const [pagine1, esperienze] = await Promise.all([ids.length ? cercaPagine(" & ") : null, cercaEsperienze()]);
  let pagine = pagine1;
  if (ids.length && !pagine?.error && (pagine?.data?.length ?? 0) < 4 && termini.length > 1) pagine = await cercaPagine(" | ");
  const err = pagine?.error || esperienze.error;
  if (err) return { testo: `Errore nella ricerca: ${err.message}`, fonti: [] as Fonte[] };

  const righeEsp = (esperienze.data || [])
    .filter((e) => esperienzaPertinente(e.marca as string | null, ambito.marca))
    .map((e) => ({ r: { fonte: "esperienza" as const, titolo: e.titolo as string, tipo: "esperienza", pagina: null, link_drive: null, testo: e.testo as string }, p: punteggioPagina(`${e.titolo} ${e.testo}`, termini) + 50 }));
  const righeMan = (pagine?.data || []).map((b) => {
    const d = perId.get(b.documento_id as string);
    return {
      r: { fonte: "manuale" as const, titolo: d?.titolo || "Documento", tipo: d?.tipo || "manuale", pagina: b.pagina as number, link_drive: d?.link_drive || null, testo: b.testo as string },
      // a parità, prima i manuali proprio del modello
      p: punteggioPagina(b.testo as string, termini) + (ambito.delModello.some((x) => x.id === b.documento_id) ? 5 : 0),
    };
  });
  const migliori = [...righeEsp, ...righeMan].sort((a, b) => b.p - a.p).slice(0, 8).map((x) => x.r);
  const intestazione = `Ricerca nei manuali di ${ambito.nome}.${avviso ? " " + avviso : ""}`;
  if (!migliori.length)
    return {
      testo: `${intestazione}\nNessuna pagina dei manuali di ${ambito.nome} contiene: ${termini.join(", ")}. Prova sinonimi o termini inglesi; se ancora niente, di' chiaramente al tecnico che nei manuali di questa macchina non c'è.`,
      fonti: [] as Fonte[],
    };
  return formattaRighe(migliori, termini, intestazione);
}

/** Ricerca su tutto l'archivio (nessuna macchina indicata, o richiesta esplicita del tecnico). */
async function cercaOvunque(parole: string, marca: string | null, richiestaEsplicita: boolean) {
  const sb = supabaseAdmin();
  const { data, error } = await sb.rpc("cerca_conoscenza", { p_parole: parole, p_marca: marca, p_limite: 8 });
  if (error) return { testo: `Errore nella ricerca: ${error.message}`, fonti: [] as Fonte[] };
  const righe = (data || []) as Riga[];
  if (!righe.length) return { testo: "Nessun risultato. Prova con altre parole chiave (sinonimi, codice, componente).", fonti: [] as Fonte[] };
  const termini = parole.split(/\s+/).filter((t) => /\d/.test(t) && t.length >= 2).concat(parole.split(/\s+/).filter((t) => t.length >= 5));
  return formattaRighe(
    righe,
    termini,
    richiestaEsplicita
      ? "Ricerca in TUTTI i manuali (anche di altre macchine): quando citi, di' sempre di quale macchina è il manuale."
      : "Ricerca in tutto l'archivio (nessuna macchina indicata): controlla che i manuali trovati siano della macchina giusta, altrimenti chiedi marca e modello.",
  );
}

/** Pezzo di testo intorno al primo punto in cui compare uno dei termini. */
function estrattoIntorno(testo: string, termini: string[], ampiezza = 700): string {
  const basso = testo.toLowerCase();
  let pos = -1;
  for (const t of termini) {
    const pezzi = t.toLowerCase().split(/[\s.\-_/:]+/).filter(Boolean);
    if (!pezzi.length) continue;
    const re = new RegExp(pezzi.map((x) => x.replace(/[*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s.\\-_/:]*"));
    const m = re.exec(basso);
    if (m) {
      pos = m.index;
      break;
    }
  }
  if (pos < 0) return testo.length > 1500 ? testo.slice(0, 1500) + "…" : testo;
  const da = Math.max(0, pos - ampiezza);
  const a = Math.min(testo.length, pos + ampiezza);
  return (da > 0 ? "…" : "") + testo.slice(da, a) + (a < testo.length ? "…" : "");
}

/** Ricerca esatta di codici errore / sigle (anche con separatori diversi), nei manuali della macchina. */
async function cercaCodice(r: Ricerca, input: Record<string, unknown>) {
  const varianti = Array.isArray(input.varianti) ? (input.varianti as unknown[]).map(String) : [String(input.varianti || "")];
  const ambito = ambitoDi(r, input);
  const sb = supabaseAdmin();
  const pulite = Array.from(
    new Set(
      varianti
        .map((v) => v.replace(/[^\p{L}\p{N} .\-_/]/gu, "").trim())
        .filter((v) => v.replace(/\D/g, "").length >= 2 || v.length >= 4),
    ),
  ).slice(0, 8);
  if (!pulite.length) return { testo: "Codice non valido: passa il codice con almeno qualche cifra.", fonti: [] as Fonte[] };
  if (ambito && !ambito.tutti.length) return { testo: avvisoAmbito(ambito), fonti: [] as Fonte[] };
  // spazi e separatori diventano "qualsiasi cosa breve" (es. 204 14 trova 204-14, 204.14, 204/14)
  const filtro = (col: string) => pulite.map((v) => `${col}.ilike.%${v.replace(/[\s.\-_/]+/g, "_")}%`).join(",");
  let qManuali = sb.from("brani").select("pagina, testo, documenti(titolo, tipo, link_drive)").or(filtro("testo"));
  // solo nei manuali della macchina: molto più veloce che leggere tutte le pagine dell'archivio
  if (ambito) qManuali = qManuali.in("documento_id", ambito.tutti.map((d) => d.id));
  const [manuali, esperienze] = await Promise.all([
    qManuali.limit(8),
    sb.from("esperienze").select("titolo, testo, marca").or(`${filtro("testo")},${filtro("titolo")}`).limit(8),
  ]);
  const err = manuali.error || esperienze.error;
  if (err) return { testo: `Errore nella ricerca: ${err.message}`, fonti: [] as Fonte[] };

  const righe: Riga[] = [
    ...(esperienze.data || [])
      .filter((e) => !ambito || esperienzaPertinente(e.marca as string | null, ambito.marca))
      .slice(0, 4)
      .map((e) => ({ fonte: "esperienza" as const, titolo: e.titolo, tipo: "esperienza", pagina: null, link_drive: null, testo: e.testo })),
    ...(manuali.data || []).map((b) => {
      const d = (Array.isArray(b.documenti) ? b.documenti[0] : b.documenti) as { titolo: string; tipo: string; link_drive: string | null } | null;
      return { fonte: "manuale" as const, titolo: d?.titolo || "Documento", tipo: d?.tipo || "manuale", pagina: b.pagina, link_drive: d?.link_drive || null, testo: b.testo };
    }),
  ];
  const dove = ambito ? `nei manuali di ${ambito.nome}` : "nell'archivio";
  const avviso = ambito ? avvisoAmbito(ambito) : "";
  if (!righe.length)
    return {
      testo: `${avviso ? avviso + "\n" : ""}Nessuna pagina ${dove} contiene ${pulite.join(" / ")}. Prova altre scritture del codice, oppure cerca_manuali con il nome del componente; se ancora niente, dillo chiaramente al tecnico.`,
      fonti: [] as Fonte[],
    };
  return formattaRighe(righe, pulite, `Ricerca del codice ${dove}.${avviso ? " " + avviso : ""}`);
}

export type Documento = {
  id: string;
  titolo: string;
  tipo: string;
  categoria?: string | null;
  marca: string | null;
  modelli: string | null;
  pagine: number;
  link_drive: string | null;
  immagini?: boolean;
  drive_file_id?: string | null;
};

export async function elencoDocumenti(): Promise<Documento[]> {
  // "*" così funziona anche se il database non ha ancora la colonna categoria
  const { data } = await supabaseAdmin().from("documenti").select("*").order("titolo").limit(500);
  return (data || []) as Documento[];
}

const rigaDocumento = (d: Documento) =>
  `- ${d.titolo} [${nomeTipo(d.tipo)}${d.marca ? `, ${d.marca}` : ""}${d.modelli ? `, ${d.modelli}` : ""}, ${d.pagine} pag.${d.immagini || suDrive(d) ? ", con immagini" : ""}]`;

function descriviDocumenti(docs: Documento[], ambito: Ambito<Documento> | null): string {
  if (!docs.length) return "DOCUMENTI DISPONIBILI: nessuno caricato per ora.";
  if (ambito) {
    // macchina scelta: si elencano solo i suoi manuali (risposta più precisa e più veloce)
    const altri = docs.length - ambito.tutti.length;
    return [
      ambito.delModello.length
        ? `MANUALI DI ${ambito.nome.toUpperCase()} (usa il titolo con leggi_documento):\n${ambito.delModello.map(rigaDocumento).join("\n")}`
        : `MANUALI DI ${ambito.nome.toUpperCase()}: NESSUNO. Non ci sono manuali caricati per questo modello: dillo chiaramente al tecnico quando la risposta dipende dal manuale.`,
      ambito.comuni.length ? `MANUALI COMUNI PERTINENTI (guida satellitare e manuali generali della marca):\n${ambito.comuni.map(rigaDocumento).join("\n")}` : "",
      altri > 0 ? `Nell'archivio ci sono altri ${altri} documenti di altre macchine: non usarli, a meno che il tecnico chieda espressamente di guardare anche lì (tutti_i_manuali).` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  const gruppi = [...CATEGORIE.map((c) => c.id as string), ""]
    .map((id) => ({ id, docs: docs.filter((d) => (d.categoria || "") === id) }))
    .filter((g) => g.docs.length);
  return (
    "DOCUMENTI DISPONIBILI per categoria (usa il titolo con leggi_documento; usa solo quelli della marca e del modello della macchina di cui si parla):\n" +
    gruppi.map((g) => `${g.id ? nomeCategoria(g.id).toUpperCase() : "SENZA CATEGORIA"}\n${g.docs.map(rigaDocumento).join("\n")}`).join("\n\n")
  );
}

/** Trova un documento per titolo tra quelli della macchina (o tutti, se il tecnico l'ha chiesto). */
function documentoNellAmbito(r: Ricerca, input: Record<string, unknown>): { doc: Documento | null; errore?: string } {
  const nome = String(input.documento || "");
  const ambito = ambitoDi(r, input);
  if (!ambito) return { doc: trovaDocumento(r.docs, nome) };
  const doc = trovaDocumento(ambito.tutti, nome);
  if (doc) return { doc };
  const altro = trovaDocumento(r.docs, nome);
  return {
    doc: null,
    errore: altro
      ? `"${altro.titolo}" non è un manuale di ${ambito.nome}. Usa i manuali di questa macchina; solo se il tecnico chiede espressamente di guardare in quel manuale, ripeti con tutti_i_manuali: true.`
      : `Documento non trovato tra i manuali di ${ambito.nome}. ${avvisoAmbito(ambito) || `Manuali disponibili:\n${ambito.tutti.map((d) => d.titolo).join("\n")}`}`,
  };
}

/** Il manuale è su Google Drive? (allora le sue pagine si possono mostrare prendendole al momento dal PDF) */
function suDrive(d: Documento) {
  return !!(d.drive_file_id || idDaLinkDrive(d.link_drive));
}

/**
 * Prepara alcune pagine da mostrare all'utente sotto la risposta.
 * Immagine salvata nell'app → percorso "manuali/<id>/<n>.jpg" e l'assistente vede l'immagine;
 * manuale su Drive → percorso "drive:<id>/<n>" (il telefono disegna la pagina dal PDF) e l'assistente ne riceve il testo.
 */
async function mostraPagine(r: Ricerca, input: Record<string, unknown>) {
  const { doc, errore } = documentoNellAmbito(r, input);
  const vuoto = { percorsi: [] as string[], fonti: [] as Fonte[] };
  if (!doc) return { ...vuoto, contenuto: (errore || "Documento non trovato.") as string | Anthropic.Beta.BetaToolResultBlockParam["content"] };
  if (!doc.immagini && !suDrive(doc)) return { ...vuoto, contenuto: `Le pagine del documento "${doc.titolo}" non si possono mostrare: descrivi a parole.` };
  const pagine = Array.from(new Set((Array.isArray(input.pagine) ? input.pagine : []).map((x) => Math.floor(Number(x)))))
    .filter((n) => n >= 1 && n <= doc.pagine)
    .slice(0, 3);
  if (!pagine.length) return { ...vuoto, contenuto: `Indica numeri di pagina tra 1 e ${doc.pagine}.` };
  const sb = supabaseAdmin();
  const percorsi: string[] = [];
  const blocchi: Anthropic.Beta.BetaToolResultBlockParam["content"] = [];
  const daTesto: number[] = [];
  for (const n of pagine) {
    if (doc.immagini) {
      const percorso = `manuali/${doc.id}/${n}.jpg`;
      const { data } = await sb.storage.from("foto").download(percorso);
      if (data) {
        percorsi.push(percorso);
        blocchi.push({ type: "text", text: `${doc.titolo}, pag. ${n}:` });
        blocchi.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(await data.arrayBuffer()).toString("base64") } });
        continue;
      }
    }
    if (suDrive(doc)) {
      percorsi.push(`drive:${doc.id}/${n}`);
      daTesto.push(n);
    }
  }
  if (!percorsi.length) return { ...vuoto, contenuto: "Queste pagine non si possono mostrare: descrivi a parole." };
  if (daTesto.length) {
    const { data } = await sb.from("brani").select("pagina, testo").eq("documento_id", doc.id).in("pagina", daTesto).order("pagina");
    for (const n of daTesto) {
      const t = (data || []).filter((b) => b.pagina === n).map((b) => b.testo as string).join("\n").trim();
      blocchi.push({
        type: "text",
        text: `${doc.titolo}, pag. ${n} (l'utente vede l'immagine della pagina; tu ne ricevi solo il testo):\n${t ? (t.length > 4000 ? t.slice(0, 4000) + "…" : t) : "(pagina senza testo, probabilmente solo disegno)"}`,
      });
    }
  }
  blocchi.push({ type: "text", text: "Queste pagine verranno mostrate all'utente sotto la tua risposta." });
  return { percorsi, fonti: pagine.map((n) => ({ fonte: "manuale" as const, titolo: doc.titolo, pagina: n, link_drive: doc.link_drive })), contenuto: blocchi };
}

/** Trova il documento giusto dal titolo (anche parziale, senza badare a maiuscole e simboli). */
export function trovaDocumento(docs: Documento[], nome: string): Documento | null {
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const n = norm(nome);
  if (!n) return null;
  const esatto = docs.find((d) => norm(d.titolo) === n);
  if (esatto) return esatto;
  const contiene = docs.filter((d) => norm(d.titolo).includes(n) || n.includes(norm(d.titolo)));
  if (contiene.length) return contiene[0];
  // per parole: il documento con più parole in comune
  const parole = n.split(" ").filter((p) => p.length >= 2);
  let migliore: Documento | null = null;
  let punti = 0;
  for (const d of docs) {
    const t = ` ${norm(d.titolo)} ${norm(d.modelli || "")} `;
    const p = parole.filter((w) => t.includes(` ${w} `) || t.includes(w)).length;
    if (p > punti) {
      punti = p;
      migliore = d;
    }
  }
  return migliore;
}

async function leggiDocumento(r: Ricerca, input: Record<string, unknown>) {
  const { doc, errore } = documentoNellAmbito(r, input);
  if (!doc) return { testo: errore || `Documento non trovato. Documenti disponibili:\n${r.docs.map((d) => d.titolo).join("\n")}`, fonti: [] as Fonte[] };
  const sb = supabaseAdmin();
  const cerca = String(input.cerca || "").trim();
  const fonte = (pagina: number): Fonte => ({ fonte: "manuale", titolo: doc.titolo, pagina, link_drive: doc.link_drive });

  if (cerca) {
    const parole = paroleDiRicerca(cerca);
    if (!parole.length) return { testo: "Scrivi qualche parola da cercare.", fonti: [] as Fonte[] };
    const cercaCon = (sep: string) =>
      sb
        .from("brani")
        .select("pagina, testo")
        .eq("documento_id", doc.id)
        .textSearch("tsv", parole.map((w) => `${w}:*`).join(sep), { config: "simple" })
        .limit(300);
    // prima le pagine con tutte le parole, se sono poche quelle con almeno una
    let { data, error } = await cercaCon(" & ");
    if (!error && (data?.length ?? 0) < 3 && parole.length > 1) ({ data, error } = await cercaCon(" | "));
    if (error) return { testo: `Errore nella ricerca: ${error.message}`, fonti: [] as Fonte[] };
    // ordina per quante parole diverse compaiono nella pagina, poi per quante volte
    const migliori = (data || []).map((r) => ({ ...r, p: punteggioPagina(r.testo, parole) })).sort((a, b) => b.p - a.p).slice(0, 6);
    if (!migliori.length) return { testo: `In "${doc.titolo}" nessuna pagina contiene: ${parole.join(", ")}. Prova sinonimi o termini inglesi (i manuali sono spesso in inglese).`, fonti: [] as Fonte[] };
    return {
      testo:
        `Documento: ${doc.titolo} (${doc.pagine} pagine). Pagine più pertinenti:\n\n` +
        migliori.map((r) => `--- pag. ${r.pagina} ---\n${estrattoIntorno(r.testo, parole, 900)}`).join("\n\n") +
        "\n\nPer leggere una pagina intera (o le successive) usa leggi_documento con pagina_da/pagina_a.",
      fonti: migliori.map((r) => fonte(r.pagina)),
    };
  }

  const da = Math.max(1, Number(input.pagina_da) || 1);
  const a = Math.min(da + 4, Number(input.pagina_a) || da + 2, doc.pagine || da + 4);
  const { data, error } = await sb.from("brani").select("pagina, testo").eq("documento_id", doc.id).gte("pagina", da).lte("pagina", a).order("pagina");
  if (error) return { testo: `Errore nella lettura: ${error.message}`, fonti: [] as Fonte[] };
  if (!data?.length) return { testo: `Nessun testo nelle pagine ${da}-${a} di "${doc.titolo}" (il documento ha ${doc.pagine} pagine).`, fonti: [] as Fonte[] };
  return {
    testo:
      `Documento: ${doc.titolo} (${doc.pagine} pagine)\n\n` +
      data.map((r) => `--- pag. ${r.pagina} ---\n${r.testo.length > 4000 ? r.testo.slice(0, 4000) + "…" : r.testo}`).join("\n\n"),
    fonti: data.map((r) => fonte(r.pagina)),
  };
}

/** Converte la cronologia salvata nel formato dei messaggi per Claude. */
async function costruisciCronologia(messaggi: Messaggio[]): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const sb = supabaseAdmin();
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  // Solo le foto degli ultimi 3 messaggi del cliente vengono rimandate, per contenere i costi
  const conFoto = new Set(messaggi.filter((m) => m.ruolo === "cliente" && m.foto.length).slice(-3).map((m) => m.id));

  for (const m of messaggi) {
    if (m.ruolo === "sistema") continue;
    if (m.ruolo === "assistente") {
      const mostrate = (m.foto || []).length ? `\n[Avevi mostrato le immagini di ${(m.foto || []).length} pagine del manuale]` : "";
      out.push({ role: "assistant", content: (m.testo || "…") + mostrate });
      continue;
    }
    const blocchi: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (conFoto.has(m.id)) {
      // le foto si scaricano tutte insieme, non una dopo l'altra
      const scaricate = await Promise.all(m.foto.map((percorso) => sb.storage.from("foto").download(percorso)));
      for (const { data } of scaricate) {
        if (data) {
          const b64 = Buffer.from(await data.arrayBuffer()).toString("base64");
          blocchi.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });
        }
      }
    } else if (m.foto.length) {
      blocchi.push({ type: "text", text: `[${m.foto.length} foto inviata/e in precedenza]` });
    }
    const prefisso = m.ruolo === "tecnico" ? `[Messaggio di ${NOME_TECNICO}, il tecnico] ` : "";
    blocchi.push({ type: "text", text: prefisso + (m.testo || (m.foto.length ? "Guarda la foto." : "…")) });
    // i messaggi consecutivi dello stesso ruolo vengono uniti
    const ultimo = out[out.length - 1];
    if (ultimo && ultimo.role === "user" && Array.isArray(ultimo.content)) {
      (ultimo.content as Anthropic.Beta.BetaContentBlockParam[]).push(...blocchi);
    } else {
      out.push({ role: "user", content: blocchi });
    }
  }
  if (out[0]?.role === "assistant") out.shift();
  return out;
}

export async function rispondi(params: {
  profilo: Profilo;
  macchine: Macchina[];
  macchinaScelta: Macchina | null;
  messaggi: Messaggio[];
  conversazioneId: string;
}): Promise<RisultatoAssistente> {
  const client = clienteAnthropic();
  const inizio = Date.now();
  // cronologia, elenco manuali e istruzioni si leggono in parallelo
  const [cronologia, documenti, istruzioniTecnico] = await Promise.all([costruisciCronologia(params.messaggi), elencoDocumenti(), leggiIstruzioni()]);
  const fonti: Fonte[] = [];
  let passataAlTecnico = false;
  const immagini: string[] = [];

  // Macchina scelta → si cerca solo nei suoi manuali (più i comuni pertinenti)
  const ricerca: Ricerca = { docs: documenti, ambito: params.macchinaScelta ? ambitoMacchina(documenti, params.macchinaScelta) : null };
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: ISTRUZIONI, cache_control: { type: "ephemeral" } },
    { type: "text", text: `ISTRUZIONI DI ${NOME_TECNICO.toUpperCase()} (valgono sempre, hanno la precedenza sulle tue conoscenze generali):\n${istruzioniTecnico}` },
    { type: "text", text: descriviDocumenti(documenti, ricerca.ambito) },
    { type: "text", text: descriviCliente(params.profilo, params.macchine, params.macchinaScelta) },
  ];

  // Il tecnico responsabile non passa i casi a sé stesso: lo strumento c'è solo per i colleghi
  const strumenti = params.profilo.ruolo === "admin" ? STRUMENTI.filter((t) => t.name !== "passa_al_tecnico") : STRUMENTI;

  for (let giro = 0; giro < 10; giro++) {
    const base = { model: MODELLO, max_tokens: 16000, system, tools: strumenti, messages: cronologia };
    let risposta: Anthropic.Beta.BetaMessage;
    const t0 = Date.now();
    try {
      risposta = await client.beta.messages.create({
        ...base,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: SFORZO },
        // memorizza tutta la conversazione fino all'ultimo messaggio: i giri successivi (dopo ogni ricerca)
        // non rileggono da capo istruzioni, elenco manuali e risultati già visti
        cache_control: { type: "ephemeral" },
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    } catch (e) {
      // richiesta rifiutata per i parametri opzionali: riprova con quelli essenziali
      if ((e as { status?: number })?.status !== 400 || /credit balance|billing/i.test(String(e))) throw e;
      console.error("Riprovo senza parametri opzionali", e);
      risposta = await client.beta.messages.create(base as Anthropic.Beta.MessageCreateParamsNonStreaming);
    }

    const u = risposta.usage;
    console.log(
      `[assistente] giro ${giro + 1}: Claude ${Date.now() - t0} ms (input ${u.input_tokens}, dalla cache ${u.cache_read_input_tokens ?? 0}, output ${u.output_tokens})`,
    );
    cronologia.push({ role: "assistant", content: risposta.content as Anthropic.Beta.BetaContentBlockParam[] });

    if (risposta.stop_reason === "refusal") {
      return {
        testo: "Su questa richiesta non posso aiutarti. Se vuoi, premi «Passa al tecnico» e ti ricontatta lui.",
        fonti,
        passataAlTecnico,
        immagini: [],
      };
    }

    const chiamate = risposta.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (risposta.stop_reason !== "tool_use" || !chiamate.length) {
      const testo = risposta.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { testo: testo || "Scusa, non ho capito bene. Puoi ripetere?", fonti: unicheFonti(fonti), passataAlTecnico, immagini: immagini.slice(0, 3) };
    }

    // le ricerche chieste nello stesso giro partono tutte insieme
    const t1 = Date.now();
    const risultati: Anthropic.Beta.BetaToolResultBlockParam[] = await Promise.all(
      chiamate.map(async (c): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        const input = c.input as Record<string, unknown>;
        try {
          if (c.name === "leggi_documento" || c.name === "cerca_codice" || c.name === "cerca_manuali") {
            const r =
              c.name === "leggi_documento" ? await leggiDocumento(ricerca, input) : c.name === "cerca_codice" ? await cercaCodice(ricerca, input) : await cercaManuali(ricerca, input);
            fonti.push(...r.fonti);
            return { type: "tool_result", tool_use_id: c.id, content: r.testo };
          }
          if (c.name === "mostra_pagine") {
            const r = await mostraPagine(ricerca, input);
            immagini.push(...r.percorsi.filter((p) => !immagini.includes(p)));
            fonti.push(...r.fonti);
            return { type: "tool_result", tool_use_id: c.id, content: r.contenuto };
          }
          if (c.name === "passa_al_tecnico") {
            await passaAlTecnico(params.conversazioneId, String(input.motivo || ""), String(input.riepilogo || ""), Boolean(input.urgente), params.profilo);
            passataAlTecnico = true;
            return { type: "tool_result", tool_use_id: c.id, content: "Fatto: il tecnico è stato avvisato." };
          }
          return { type: "tool_result", tool_use_id: c.id, content: "Strumento sconosciuto", is_error: true };
        } catch (e) {
          console.error(`Errore nello strumento ${c.name}`, e);
          return { type: "tool_result", tool_use_id: c.id, content: `Errore: ${e instanceof Error ? e.message : String(e)}`, is_error: true };
        }
      }),
    );
    console.log(`[assistente] giro ${giro + 1}: ${chiamate.map((c) => c.name).join(", ")} in ${Date.now() - t1} ms (totale ${Date.now() - inizio} ms)`);
    cronologia.push({ role: "user", content: risultati });
  }
  return { testo: "Ci sto mettendo troppo. Ti passo al tecnico che ti ricontatterà.", fonti: unicheFonti(fonti), passataAlTecnico, immagini: immagini.slice(0, 3) };
}

function unicheFonti(fonti: Fonte[]) {
  const viste = new Set<string>();
  return fonti.filter((f) => {
    const k = `${f.titolo}|${f.pagina}`;
    if (viste.has(k)) return false;
    viste.add(k);
    return true;
  });
}

/** Segna la conversazione come "al tecnico" e manda un avviso (Telegram, se configurato). */
export async function passaAlTecnico(conversazioneId: string, motivo: string, riepilogo: string, urgente: boolean, profilo: Profilo) {
  const sb = supabaseAdmin();
  await sb
    .from("conversazioni")
    .update({
      stato: "al_tecnico",
      motivo_tecnico: `${urgente ? "URGENTE — " : ""}${motivo}${riepilogo ? `\n\n${riepilogo}` : ""}`,
      passata_il: new Date().toISOString(),
      letta_dal_tecnico: false,
    })
    .eq("id", conversazioneId);
  await avvisaTecnico(
    `${urgente ? "🚨 URGENTE\n" : ""}🧑‍🌾 ${profilo.nome || profilo.email}${profilo.telefono ? ` (${profilo.telefono})` : ""}\n${motivo}\n\n${riepilogo}`,
    conversazioneId,
  );
}

export async function avvisaTecnico(testo: string, conversazioneId: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  const sito = await indirizzoSito();
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: `${testo}\n\n${sito}/admin/conversazioni/${conversazioneId}`.slice(0, 4000) }),
    });
  } catch {
    // l'avviso non è indispensabile
  }
}

/** Titolo breve della conversazione, dal primo messaggio. */
export function titoloDa(testo: string) {
  const t = testo.replace(/\s+/g, " ").trim();
  if (!t) return "Richiesta con foto";
  return t.length > 60 ? t.slice(0, 57) + "…" : t;
}
