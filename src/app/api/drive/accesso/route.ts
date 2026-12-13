import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { accessoDiretto } from "@/lib/drive";
import { idDaLinkDrive } from "@/lib/linkDrive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Dà al browser quello che serve per leggere un PDF direttamente da Google Drive (niente traffico su Vercel).
 * ?doc=ID_DOCUMENTO  → manuale dell'app (chiunque sia collegato)
 * ?id=ID_DRIVE       → qualsiasi PDF della cartella condivisa (solo admin, per l'importazione)
 * Risponde { id, gettone, scade, dimensione }. Il gettone è di sola lettura e vede solo le cartelle condivise con l'app.
 */
export async function GET(req: Request) {
  const u = await utenteApi();
  if (!u) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });
  const url = new URL(req.url);
  const doc = url.searchParams.get("doc") || "";
  let id = url.searchParams.get("id") || "";
  if (doc) {
    if (!/^[0-9a-f-]{36}$/i.test(doc)) return NextResponse.json({ errore: "Richiesta non valida" }, { status: 400 });
    const { data: d } = await supabaseAdmin().from("documenti").select("drive_file_id, link_drive").eq("id", doc).maybeSingle();
    id = (d?.drive_file_id as string | null) || idDaLinkDrive(d?.link_drive as string | null) || "";
    if (!id) return NextResponse.json({ errore: "Questo manuale non è collegato a Google Drive" }, { status: 404 });
  } else {
    if (u.profilo.ruolo !== "admin") return NextResponse.json({ errore: "Solo admin" }, { status: 403 });
    if (!/^[\w-]{10,}$/.test(id)) return NextResponse.json({ errore: "Richiesta non valida" }, { status: 400 });
  }
  try {
    const a = await accessoDiretto(id);
    return NextResponse.json({ id, ...a }, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ errore: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
