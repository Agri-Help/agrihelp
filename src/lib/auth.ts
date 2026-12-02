import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseSessione } from "./supabase/server";
import type { Profilo } from "./tipi";

/**
 * Restituisce l'utente collegato e il suo profilo.
 * Se l'email è quella dell'amministratore (ADMIN_EMAIL) e il profilo non esiste, lo crea.
 */
// cache(): nella stessa richiesta (layout + pagina) Supabase viene interrogato una volta sola
export const utenteCorrente = cache(async function utenteCorrente(): Promise<{ id: string; email: string; profilo: Profilo | null } | null> {
  const sb = await supabaseSessione();
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user?.email) return null;

  const admin = supabaseAdmin();
  const { data: profilo } = await admin.from("profili").select("*").eq("id", user.id).maybeSingle();
  if (profilo) return { id: user.id, email: user.email, profilo: profilo as Profilo };

  // Scheda cliente creata con la stessa email ma legata a un vecchio account (cancellato o ricreato): la ricollego
  const ricollegato = await ricollegaScheda(user.id, user.email);
  if (ricollegato) return { id: user.id, email: user.email, profilo: ricollegato };

  const emailAdmin = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (emailAdmin && user.email.toLowerCase() === emailAdmin) {
    const { data: nuovo } = await admin
      .from("profili")
      .insert({ id: user.id, email: user.email, nome: "Tecnico", ruolo: "admin", gettoni: 0 })
      .select("*")
      .single();
    return { id: user.id, email: user.email, profilo: nuovo as Profilo };
  }
  return { id: user.id, email: user.email, profilo: null };
});

/** Per le pagine: utente invitato e attivo, altrimenti alla pagina di accesso. */
export async function richiediUtente() {
  const u = await utenteCorrente();
  if (!u) redirect("/accedi");
  if (!u.profilo || !u.profilo.attivo) redirect("/accedi?errore=non-autorizzato");
  return { ...u, profilo: u.profilo };
}

export async function richiediAdmin() {
  const u = await richiediUtente();
  if (u.profilo.ruolo !== "admin") redirect("/chat");
  return u;
}

/** Per le API: restituisce null invece di reindirizzare. */
export async function utenteApi() {
  const u = await utenteCorrente();
  if (!u?.profilo || !u.profilo.attivo) return null;
  return { ...u, profilo: u.profilo };
}

/**
 * Se esiste una scheda cliente con questa email ma legata a un altro account che non esiste più,
 * la sposta sul nuovo account (con macchine, richieste e gettoni). Restituisce la scheda o null.
 */
export async function ricollegaScheda(nuovoId: string, email: string, forza = false): Promise<Profilo | null> {
  const admin = supabaseAdmin();
  const { data: schede } = await admin.from("profili").select("*").ilike("email", email.trim().replace(/[%_\\]/g, "\\$&")).neq("id", nuovoId);
  const vecchia = (schede || [])[0] as Profilo | undefined;
  if (!vecchia || vecchia.ruolo === "admin") return null;
  if (!forza) {
    const { data: vecchioAccount } = await admin.auth.admin.getUserById(vecchia.id);
    if (vecchioAccount?.user) return null; // il vecchio account esiste ancora: decide il tecnico
  }
  const { data: nuova, error } = await admin
    .from("profili")
    .insert({ ...vecchia, id: nuovoId, email: email.toLowerCase(), creato_il: vecchia.creato_il })
    .select("*")
    .single();
  if (error || !nuova) return null;
  for (const t of ["macchine", "conversazioni", "movimenti_gettoni"]) {
    await admin.from(t).update({ cliente_id: nuovoId }).eq("cliente_id", vecchia.id);
  }
  await admin.from("profili").delete().eq("id", vecchia.id);
  return nuova as Profilo;
}
