import { NextResponse } from "next/server";
import { utenteApi } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { chiaveDrive, elencaPdf } from "@/lib/drive";
import { idDaLinkDrive } from "@/lib/linkDrive";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Elenco dei PDF nelle cartelle Drive condivise con l'app, con quelli già importati segnati. */
export async function GET() {
  const u = await utenteApi();
  if (!u || u.profilo.ruolo !== "admin") return NextResponse.json({ errore: "Solo admin" }, { status: 403 });
  const chiave = chiaveDrive();
  if (!chiave) return NextResponse.json({ collegato: false });
  try {
    const [{ cartelle, pdf }, { data: documenti }] = await Promise.all([
      elencaPdf(),
      supabaseAdmin().from("documenti").select("id, drive_file_id, link_drive").limit(5000),
    ]);
    const presenti = new Map<string, string>();
    for (const d of documenti || []) {
      const id = d.drive_file_id || idDaLinkDrive(d.link_drive);
      if (id) presenti.set(id, d.id);
    }
    return NextResponse.json({
      collegato: true,
      email: chiave.client_email,
      cartelle,
      pdf: pdf.map((p) => ({ ...p, documento: presenti.get(p.id) || null })),
    });
  } catch (e) {
    return NextResponse.json({ collegato: true, email: chiave.client_email, errore: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
