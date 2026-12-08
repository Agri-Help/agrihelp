import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { pezzoPdf } from "@/lib/drive";
import { idDaLinkDrive } from "@/lib/linkDrive";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MASSIMO = 3 << 20; // 3 MB per volta (Vercel non risponde con più di 4,5 MB)

/**
 * Un pezzo del PDF di un manuale già caricato nell'app, letto al momento da Google Drive.
 * Serve al browser per disegnare la pagina citata senza salvarne l'immagine su Supabase.
 * Uso: /api/pagina/pdf?doc=ID_DOCUMENTO&da=0&a=1048575 (byte inclusi). Solo per i manuali dell'app, non per altri file di Drive.
 */
export async function GET(req: Request) {
  const u = await utenteApi();
  if (!u) return NextResponse.json({ errore: "Accesso non autorizzato" }, { status: 401 });
  const url = new URL(req.url);
  const doc = url.searchParams.get("doc") || "";
  const da = Math.floor(Number(url.searchParams.get("da")));
  let a = Math.floor(Number(url.searchParams.get("a")));
  if (!/^[0-9a-f-]{36}$/i.test(doc) || !(da >= 0) || !(a >= da)) return NextResponse.json({ errore: "Richiesta non valida" }, { status: 400 });
  a = Math.min(a, da + MASSIMO - 1);

  const { data: d } = await supabaseAdmin().from("documenti").select("*").eq("id", doc).maybeSingle();
  const idDrive = (d?.drive_file_id as string | null) || idDaLinkDrive(d?.link_drive as string | null);
  if (!idDrive) return NextResponse.json({ errore: "Questo manuale non è collegato a Google Drive" }, { status: 404 });

  try {
    const r = await pezzoPdf(idDrive, da, a);
    const dati = await r.arrayBuffer();
    const totale = Number((r.headers.get("content-range") || "").split("/")[1]) || (r.status === 200 ? dati.byteLength : 0);
    return new NextResponse(dati, {
      headers: { "content-type": "application/octet-stream", "x-dimensione": String(totale), "cache-control": "private, max-age=3600" },
    });
  } catch (e) {
    return NextResponse.json({ errore: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
