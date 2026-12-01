import type Anthropic from "@anthropic-ai/sdk";

/**
 * Alcuni modelli Claude non accettano tool_choice "tool"/"any" (errore 400).
 * Qui si lascia la scelta "auto", si chiede nel testo di usare lo strumento e,
 * se il modello risponde invece con del JSON nel testo, lo si legge comunque.
 */
export function leggiStrumento(risposta: Anthropic.Message, nome: string): Record<string, unknown> {
  const blocco = risposta.content.find((b) => b.type === "tool_use" && b.name === nome);
  if (blocco && blocco.type === "tool_use") return blocco.input as Record<string, unknown>;
  const testo = risposta.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
  const inizio = testo.indexOf("{");
  const fine = testo.lastIndexOf("}");
  if (inizio >= 0 && fine > inizio) {
    try {
      return JSON.parse(testo.slice(inizio, fine + 1));
    } catch {
      /* sotto */
    }
  }
  throw new Error("L'AI non ha restituito i campi richiesti, riprova");
}

export const istruzioneStrumento = (nome: string) => `\n\nRispondi SOLO chiamando lo strumento "${nome}", senza altro testo.`;
