import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { utenteApi } from "@/lib/auth";
import { clienteAnthropic, spiegaErroreAnthropic } from "@/lib/assistente";
import { MACCHINE_NOTE, MODELLI_NOTI, tipoMacchina } from "@/lib/categorie";
import { istruzioneStrumento, leggiStrumento } from "@/lib/strumentoObbligato";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODELLO = (process.env.CLAUDE_MODEL || "").trim() || "claude-opus-5-5";

const STRUMENTO: Anthropic.Tool = {
  name: "leggi_targhetta",
  description: "Registra i dati letti sulla targhetta della macchina.",
  input_schema: {
    type: "object",
    properties: {
      targhetta_visibile: { type: "boolean", description: "true se nella foto c'è una targhetta o un adesivo di identificazione leggibile." },
      marca: { type: "string", description: "Marca (es. McCormick, Kverneland). Vuoto se non si capisce." },
      modello: {
        type: "string",
        description: "Modello. Se è una delle macchine vendute dal tecnico, scrivilo ESATTAMENTE come nell'elenco. Vuoto se non si capisce.",
      },
      matricola: {
        type: "string",
        description: "Numero di serie / matricola / numero di telaio / VIN, copiato carattere per carattere, senza spazi aggiunti. Vuoto se non c'è.",
      },
      anno: { type: "string", description: "Anno di costruzione (4 cifre). Vuoto se non c'è." },
      testo_letto: { type: "string", description: "Il testo principale letto sulla targhetta, riga per riga separato da ' · ' (max 300 caratteri)." },
      dubbi: {
        type: "string",
        description: "In italiano, breve: cosa non si legge bene o caratteri incerti (es. '0 o O nella matricola'). Vuoto se tutto chiaro.",
      },
    },
    required: ["targhetta_visibile", "marca", "modello", "matricola", "anno", "testo_letto", "dubbi"],
  },
};

const ELENCO = Object.entries(MODELLI_NOTI)
  .map(([m, l]) => `${m}: ${l.map((x) => `${x} (${tipoMacchina(m, x)})`).join(", ")}`)
  .join("\n");

/** Riporta marca e modello letti alla forma usata nell'elenco delle macchine vendute, se corrispondono. */
function normalizza(marca: string, modello: string) {
  const semplice = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const marcaNota = Object.keys(MODELLI_NOTI).find((m) => semplice(m) === semplice(marca));
  if (!marcaNota) return { marca, modello, inElenco: false };
  const voce = MACCHINE_NOTE.find(([m, , x]) => m === marcaNota && semplice(x) === semplice(modello));
  return { marca: marcaNota, modello: voce ? voce[2] : modello, inElenco: !!voce };
}

/** Legge dalla foto della targhetta marca, modello, matricola e anno della macchina. */
export async function POST(req: Request) {
  const utente = await utenteApi();
  if (!utente) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });

  const { foto, qr } = (await req.json()) as { foto?: string; qr?: string };
  const testoQr = (qr || "").trim().slice(0, 2000);
  const m = (foto || "").match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
  if (!m) return NextResponse.json({ errore: "Foto mancante" }, { status: 400 });
  if (m[2].length > 7_000_000) return NextResponse.json({ errore: "Foto troppo grande" }, { status: 400 });

  let x: Record<string, unknown>;
  try {
    const risposta = await clienteAnthropic().messages.create({
      model: MODELLO,
      max_tokens: 2000,
      tools: [STRUMENTO],
      tool_choice: { type: "auto" },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: `image/${m[1]}` as "image/jpeg", data: m[2] } },
            {
              type: "text",
              text:
                `Questa è la foto della targhetta di identificazione di una macchina agricola (trattore, attrezzo, telescopico, pala, ecc.), scattata in campo o in officina: può essere storta, sporca, riflessa o in parte coperta.\n` +
                (testoQr
                  ? `Nella foto c'è un codice QR, già decodificato dal telefono. Contenuto esatto del QR:\n"""${testoQr}"""\nUsa i dati del QR come fonte principale (sono esatti); completa con quello che si legge sulla targhetta, se c'è.\n`
                  : "") +
                `Leggi marca, modello, matricola (numero di serie / telaio / VIN / "Serial No." / "N° de série" / "Fahrgestell-Nr.") e anno di costruzione. Non inventare: se un dato non si legge lascialo vuoto e scrivi il dubbio.\n` +
                `Se la targhetta riporta un codice tecnico del modello diverso dal nome commerciale, usa il nome commerciale dell'elenco qui sotto quando corrisponde con certezza.\n` +
                `Macchine vendute dal tecnico:\n${ELENCO}` +
                istruzioneStrumento(STRUMENTO.name),
            },
          ],
        },
      ],
    });
    x = leggiStrumento(risposta, STRUMENTO.name);
  } catch (e) {
    console.error("Errore lettura targhetta", e);
    return NextResponse.json({ errore: `Non riesco a leggere la targhetta. Motivo: ${spiegaErroreAnthropic(e)}` }, { status: 502 });
  }

  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const n = normalizza(str(x.marca, 80), str(x.modello, 120));
  const anno = str(x.anno, 4).match(/^(19|20)\d\d$/) ? str(x.anno, 4) : "";
  return NextResponse.json({
    letta: (x.targhetta_visibile !== false || !!testoQr) && !!(n.marca || n.modello || str(x.matricola, 60)),
    marca: n.marca,
    modello: n.modello,
    inElenco: n.inElenco,
    tipo: n.inElenco ? tipoMacchina(n.marca, n.modello) : "",
    matricola: str(x.matricola, 60).replace(/\s+/g, ""),
    anno,
    testo: str(x.testo_letto, 300),
    qr: testoQr,
    dubbi: str(x.dubbi, 200),
  });
}
