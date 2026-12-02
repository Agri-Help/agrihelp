import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { pezzoPdf } from "@/lib/drive";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MASSIMO = 3 << 20; // 3 MB per volta (Vercel non risponde con più di 4,5 MB)

/**
 * Un pezzo di un PDF di Drive, per il lettore di PDF nel browser dell'admin.
 * Uso: /api/admin/drive/file?id=ID&da=0&a=1048575 (byte inclusi). Risponde con l'intestazione
 * "x-dimensione" = grandezza totale del file.
 */
export async function GET(req: Request) {
  const u = await utenteApi();
  if (!u || u.profilo.ruolo !== "admin") return NextResponse.json({ errore: "Solo admin" }, { status: 403 });
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const da = Math.floor(Number(url.searchParams.get("da")));
  let a = Math.floor(Number(url.searchParams.get("a")));
  if (!/^[\w-]{10,}$/.test(id) || !(da >= 0) || !(a >= da)) return NextResponse.json({ errore: "Richiesta non valida" }, { status: 400 });
  a = Math.min(a, da + MASSIMO - 1);
  try {
    const r = await pezzoPdf(id, da, a);
    const dati = await r.arrayBuffer();
    // "bytes 0-1048575/136400000" → dimensione totale
    const totale = Number((r.headers.get("content-range") || "").split("/")[1]) || (r.status === 200 ? dati.byteLength : 0);
    return new NextResponse(dati, {
      headers: {
        "content-type": "application/octet-stream",
        "x-dimensione": String(totale),
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ errore: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
