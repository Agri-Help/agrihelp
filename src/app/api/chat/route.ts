import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { rispondi, titoloDa, spiegaErroreAnthropic } from "@/lib/assistente";
import type { Macchina, Messaggio } from "@/lib/tipi";
import { conUrlFoto } from "@/lib/foto";
import { tipoMacchina } from "@/lib/categorie";

export const runtime = "nodejs";
export const maxDuration = 120;

type Corpo = {
  conversazioneId?: string | null;
  macchinaId?: string | null;
  macchina?: { marca?: string; modello?: string; matricola?: string; anno?: number } | null; // macchina su cui si lavora (dall'elenco, scritta a mano o letta dalla targhetta)
  testo?: string;
  foto?: string[]; // immagini JPEG in base64 (già ridotte dal telefono)
};

export async function POST(req: Request) {
  const utente = await utenteApi();
  if (!utente) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });
  const profilo = utente.profilo;
  const sb = supabaseAdmin();

  const corpo = (await req.json()) as Corpo;
  const testo = (corpo.testo || "").trim().slice(0, 4000);
  const fotoB64 = (corpo.foto || []).slice(0, 4);
  if (!testo && !fotoB64.length) return NextResponse.json({ errore: "Messaggio vuoto" }, { status: 400 });

  // App interna (tecnico e colleghi): le domande non consumano più gettoni. I saldi restano salvati.

  // Macchine già usate da questa persona
  const { data: macchineRaw } = await sb.from("macchine").select("*").eq("cliente_id", profilo.id).order("creato_il");
  const macchine = (macchineRaw || []) as Macchina[];

  // Macchina scelta nella chat: la ritrova tra quelle già usate o la aggiunge
  const marca = (corpo.macchina?.marca || "").trim().slice(0, 80);
  const modello = (corpo.macchina?.modello || "").trim().slice(0, 120);
  const matricola = String(corpo.macchina?.matricola || "").replace(/\s+/g, "").toUpperCase().slice(0, 60);
  const annoNum = Number(corpo.macchina?.anno);
  const anno = Number.isInteger(annoNum) && annoNum >= 1900 && annoNum <= 2100 ? annoNum : null;
  let macchinaScelta: string | null | undefined = undefined; // undefined = non indicata dal telefono
  if (corpo.macchina === null) macchinaScelta = null;
  if (marca && modello) {
    // Con la matricola (letta dalla targhetta) ogni esemplare è una macchina a sé
    const esistente = macchine.find(
      (m) =>
        m.marca.toLowerCase() === marca.toLowerCase() &&
        m.modello.toLowerCase() === modello.toLowerCase() &&
        (m.matricola || "").toUpperCase() === matricola,
    );
    if (esistente) {
      macchinaScelta = esistente.id;
      if (anno && !esistente.anno) {
        await sb.from("macchine").update({ anno }).eq("id", esistente.id);
        esistente.anno = anno;
      }
    } else {
      const { data: nuovaMacchina } = await sb
        .from("macchine")
        .insert({ cliente_id: profilo.id, marca, modello, matricola: matricola || null, anno, tipo: (tipoMacchina(marca, modello) || "macchina").toLowerCase() })
        .select("*")
        .single();
      if (nuovaMacchina) {
        macchine.push(nuovaMacchina as Macchina);
        macchinaScelta = nuovaMacchina.id as string;
      }
    }
  }

  // Conversazione: esistente (del cliente) o nuova
  let conversazioneId = corpo.conversazioneId || null;
  let macchinaId = macchinaScelta !== undefined ? macchinaScelta : corpo.macchinaId || null;
  if (conversazioneId) {
    const { data: conv } = await sb.from("conversazioni").select("*").eq("id", conversazioneId).maybeSingle();
    if (!conv || conv.cliente_id !== profilo.id) return NextResponse.json({ errore: "Conversazione non trovata" }, { status: 404 });
    // Se a metà chat si cambia macchina, la conversazione la segue
    if (macchinaScelta !== undefined && macchinaScelta !== conv.macchina_id) {
      await sb.from("conversazioni").update({ macchina_id: macchinaScelta }).eq("id", conversazioneId);
    } else macchinaId = conv.macchina_id;
  } else {
    if (macchinaId && !macchine.some((m) => m.id === macchinaId)) macchinaId = null;
    const { data: nuova, error } = await sb
      .from("conversazioni")
      .insert({ cliente_id: profilo.id, macchina_id: macchinaId, titolo: titoloDa(testo) })
      .select("id")
      .single();
    if (error || !nuova) return NextResponse.json({ errore: "Impossibile creare la conversazione" }, { status: 500 });
    conversazioneId = nuova.id as string;
  }

  // Salva le foto nell'archivio privato
  const percorsi: string[] = [];
  for (const b64 of fotoB64) {
    const dati = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
    if (dati.length > 5_000_000) continue;
    const percorso = `${profilo.id}/${conversazioneId}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from("foto").upload(percorso, dati, { contentType: "image/jpeg" });
    if (!error) percorsi.push(percorso);
  }

  await sb.from("messaggi").insert({ conversazione_id: conversazioneId, ruolo: "cliente", testo, foto: percorsi });

  const { data: storia } = await sb
    .from("messaggi")
    .select("*")
    .eq("conversazione_id", conversazioneId)
    .order("creato_il")
    .limit(60);

  let risposta;
  try {
    risposta = await rispondi({
      profilo,
      macchine,
      macchinaScelta: macchine.find((m) => m.id === macchinaId) || null,
      messaggi: (storia || []) as Messaggio[],
      conversazioneId: conversazioneId!,
    });
  } catch (e) {
    console.error("Errore assistente", e);
    return NextResponse.json(
      {
        errore: `L'assistente non risponde. Motivo: ${spiegaErroreAnthropic(e)}`,
        conversazioneId,
      },
      { status: 502 },
    );
  }

  const { data: msg } = await sb
    .from("messaggi")
    .insert({ conversazione_id: conversazioneId, ruolo: "assistente", testo: risposta.testo, fonti: risposta.fonti, foto: risposta.immagini })
    .select("*")
    .single();

  await sb
    .from("conversazioni")
    .update({ aggiornato_il: new Date().toISOString() })
    .eq("id", conversazioneId);

  const { data: conv } = await sb.from("conversazioni").select("*").eq("id", conversazioneId).single();
  const messaggi = await conUrlFoto((storia || []).concat(msg ? [msg] : []) as Messaggio[]);

  return NextResponse.json({ conversazione: conv, messaggi, macchina: macchine.find((m) => m.id === conv?.macchina_id) || null });
}
