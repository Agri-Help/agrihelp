import { supabaseAdmin } from "./supabase/server";
import type { Messaggio } from "./tipi";

/** Pagine di manuale da prendere da Google Drive ("drive:<id documento>/<pagina>"): le disegna il telefono, non sono file salvati. */
export const eDrive = (p: string) => p.startsWith("drive:");

/** Aggiunge ai messaggi dei link temporanei (1 ora) per vedere le foto. */
export async function conUrlFoto(messaggi: Messaggio[]): Promise<Messaggio[]> {
  const percorsi = messaggi.flatMap((m) => (m.foto || []).filter((p) => !eDrive(p)));
  if (!percorsi.length) return messaggi;
  const { data } = await supabaseAdmin().storage.from("foto").createSignedUrls(percorsi, 3600);
  const mappa = new Map((data || []).map((d) => [d.path, d.signedUrl]));
  return messaggi.map((m) => ({ ...m, fotoUrl: (m.foto || []).filter((p) => !eDrive(p)).map((p) => mappa.get(p) || "").filter(Boolean) }));
}
