import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { elencoDocumenti, trovaDocumento } from "@/lib/assistente";

/**
 * Una singola pagina di un manuale citato dall'assistente.
 * Se il manuale è stato caricato "testo e immagini" restituisce l'immagine della pagina (link temporaneo),
 * altrimenti il testo di quella pagina. Il manuale intero non viene mai inviato.
 */
export async function GET(req: Request) {
  const utente = await utenteApi();
  if (!utente) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });

  const url = new URL(req.url);
  const titolo = (url.searchParams.get("titolo") || "").trim();
  const pagina = Math.floor(Number(url.searchParams.get("pagina")));
  if (!titolo || !Number.isFinite(pagina) || pagina < 1) return NextResponse.json({ errore: "Citazione non valida" }, { status: 400 });

  const doc = trovaDocumento(await elencoDocumenti(), titolo);
  if (!doc) return NextResponse.json({ errore: `Non trovo il manuale "${titolo}" tra quelli caricati.` }, { status: 404 });
  if (doc.pagine && pagina > doc.pagine)
    return NextResponse.json({ errore: `Il manuale "${doc.titolo}" ha ${doc.pagine} pagine: la pagina ${pagina} non esiste.` }, { status: 404 });

  const sb = supabaseAdmin();
  let immagine: string | null = null;
  if (doc.immagini && url.searchParams.get("solo_testo") !== "1") {
    const { data } = await sb.storage.from("foto").createSignedUrl(`manuali/${doc.id}/${pagina}.jpg`, 3600);
    immagine = data?.signedUrl || null;
  }
  let testo: string | null = null;
  if (!immagine) {
    const { data } = await sb.from("brani").select("testo").eq("documento_id", doc.id).eq("pagina", pagina).order("id");
    testo = (data || []).map((b) => b.testo as string).join("\n").trim() || null;
  }

  return NextResponse.json({
    titolo: doc.titolo,
    pagina,
    pagine: doc.pagine,
    immagine,
    testo,
    conImmagini: !!doc.immagini,
    linkDrive: doc.link_drive,
    admin: utente.profilo.ruolo === "admin",
  });
}
