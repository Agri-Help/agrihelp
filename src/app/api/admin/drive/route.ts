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
      supabaseAdmin().from("documenti").select("*").limit(5000),
    ]);
    type Riga = { id: string; titolo: string; marca: string | null; drive_file_id: string | null; link_drive: string | null; confermato?: boolean };
    const presenti = new Map<string, Riga>();
    for (const d of (documenti || []) as Riga[]) {
      const id = d.drive_file_id || idDaLinkDrive(d.link_drive);
      if (id && !presenti.has(id)) presenti.set(id, d);
    }
    const suDrive = new Set(pdf.map((p) => p.id));
    // manuali che sono nell'app ma non (più) nella cartella di Drive: caricati dal PC, oppure tolti o spostati fuori da Drive
    const soloApp = ((documenti || []) as Riga[])
      .filter((d) => {
        const id = d.drive_file_id || idDaLinkDrive(d.link_drive);
        return !id || !suDrive.has(id);
      })
      .map((d) => ({ id: d.id, titolo: d.titolo, marca: d.marca, daDrive: Boolean(d.drive_file_id || idDaLinkDrive(d.link_drive)) }))
      .sort((a, b) => `${a.marca || ""} ${a.titolo}`.localeCompare(`${b.marca || ""} ${b.titolo}`));
    return NextResponse.json({
      collegato: true,
      email: chiave.client_email,
      cartelle,
      pdf: pdf.map((p) => {
        const d = presenti.get(p.id);
        return { ...p, documento: d?.id || null, titoloApp: d?.titolo || null, pronto: d ? d.confermato !== false : false };
      }),
      soloApp,
    });
  } catch (e) {
    return NextResponse.json({ collegato: true, email: chiave.client_email, errore: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
