import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { elencoDocumenti, trovaDocumento } from "@/lib/assistente";
import { idDaLinkDrive } from "@/lib/linkDrive";

/**
 * Una singola pagina di un manuale citato dall'assistente.
 * Se l'immagine della pagina è salvata nell'app restituisce quella (link temporaneo); se il manuale è su Google Drive
 * dice al browser di disegnare la pagina prendendola da Drive (daDrive); in ogni caso c'è anche il testo della pagina di riserva.
 */
export async function GET(req: Request) {
  const utente = await utenteApi();
  if (!utente) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });

  const url = new URL(req.url);
  const titolo = (url.searchParams.get("titolo") || "").trim();
  const docId = (url.searchParams.get("doc") || "").trim();
  const pagina = Math.floor(Number(url.searchParams.get("pagina")));
  if ((!titolo && !docId) || !Number.isFinite(pagina) || pagina < 1) return NextResponse.json({ errore: "Citazione non valida" }, { status: 400 });

  const docs = await elencoDocumenti();
  const doc = (docId && docs.find((d) => d.id === docId)) || trovaDocumento(docs, titolo);
  if (!doc) return NextResponse.json({ errore: `Non trovo il manuale "${titolo}" tra quelli caricati.` }, { status: 404 });
  if (doc.pagine && pagina > doc.pagine)
    return NextResponse.json({ errore: `Il manuale "${doc.titolo}" ha ${doc.pagine} pagine: la pagina ${pagina} non esiste.` }, { status: 404 });

  const sb = supabaseAdmin();
  let immagine: string | null = null;
  if (doc.immagini && url.searchParams.get("solo_testo") !== "1") {
    const { data } = await sb.storage.from("foto").createSignedUrl(`manuali/${doc.id}/${pagina}.jpg`, 3600);
    immagine = data?.signedUrl || null;
  }
  const daDrive = !!(doc.drive_file_id || idDaLinkDrive(doc.link_drive));
  let testo: string | null = null;
  if (!immagine) {
    const { data } = await sb.from("brani").select("testo").eq("documento_id", doc.id).eq("pagina", pagina).order("id");
    testo = (data || []).map((b) => b.testo as string).join("\n").trim() || null;
  }

  return NextResponse.json({
    documentoId: doc.id,
    titolo: doc.titolo,
    pagina,
    pagine: doc.pagine,
    immagine,
    testo,
    conImmagini: !!doc.immagini,
    daDrive,
    linkDrive: doc.link_drive,
    admin: utente.profilo.ruolo === "admin",
  });
}
