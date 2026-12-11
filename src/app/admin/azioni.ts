"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { richiediAdmin, ricollegaScheda } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/server";
import { riassumiCaso, type BozzaEsperienza } from "@/lib/riassumi";
import { spiegaErroreAnthropic } from "@/lib/assistente";
import { indirizzoSito } from "@/lib/sito";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => {
  const v = parseInt(s(f, k), 10);
  return Number.isFinite(v) ? v : null;
};

// ---------- CLIENTI ----------

export async function invitaCliente(f: FormData) {
  await richiediAdmin();
  const sb = supabaseAdmin();
  const email = s(f, "email").toLowerCase();
  if (!email) throw new Error("Email obbligatoria");
  const sito = await indirizzoSito();

  let userId: string | null = null;
  const { data, error } = await sb.auth.admin.inviteUserByEmail(email, { redirectTo: `${sito}/auth/callback` });
  if (data?.user) userId = data.user.id;
  if (error) {
    // utente già esistente: lo cerco
    for (let page = 1; page <= 20 && !userId; page++) {
      const { data: lista } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      const trovato = lista?.users.find((u) => u.email?.toLowerCase() === email);
      if (trovato) userId = trovato.id;
      if (!lista || lista.users.length < 200) break;
    }
    if (!userId) redirect(`/admin/clienti?errore=${encodeURIComponent("Invito non riuscito: " + error.message)}`);
  }

  const gettoni = n(f, "gettoni") ?? 100;
  const { error: e2 } = await sb.from("profili").upsert({
    id: userId!,
    email,
    nome: s(f, "nome"),
    telefono: s(f, "telefono") || null,
    azienda: s(f, "azienda") || null,
    ruolo: s(f, "ruolo") === "collega" ? "collega" : "cliente",
    attivo: true,
    gettoni: 0,
  });
  if (e2) redirect(`/admin/clienti?errore=${encodeURIComponent(e2.message)}`);
  if (gettoni > 0) await sb.rpc("ricarica_gettoni", { p_cliente: userId, p_quantita: gettoni, p_motivo: s(f, "motivo_gettoni") || "Gettoni iniziali" });

  const marca = s(f, "marca");
  const modello = s(f, "modello");
  if (marca && modello) {
    await sb.from("macchine").insert({
      cliente_id: userId,
      marca,
      modello,
      anno: n(f, "anno"),
      matricola: s(f, "matricola") || null,
      guida_satellitare: s(f, "guida_satellitare") || null,
    });
  }
  revalidatePath("/admin/clienti");
  redirect(`/admin/clienti/${userId}?ok=invitato`);
}

export async function aggiornaCliente(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  await supabaseAdmin()
    .from("profili")
    .update({
      nome: s(f, "nome"),
      telefono: s(f, "telefono") || null,
      azienda: s(f, "azienda") || null,
      ruolo: s(f, "ruolo") === "collega" ? "collega" : "cliente",
      note: s(f, "note") || null,
    })
    .eq("id", id)
    .neq("ruolo", "admin");
  revalidatePath(`/admin/clienti/${id}`);
}

export async function cambiaAccesso(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  await supabaseAdmin().from("profili").update({ attivo: s(f, "attivo") === "true" }).eq("id", id).neq("ruolo", "admin");
  revalidatePath(`/admin/clienti/${id}`);
  revalidatePath("/admin/clienti");
}

export async function ricaricaGettoni(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  const q = n(f, "quantita");
  if (!q) return;
  await supabaseAdmin().rpc("ricarica_gettoni", {
    p_cliente: id,
    p_quantita: q,
    p_motivo: s(f, "motivo") || (q > 0 ? "Ricarica" : "Correzione"),
  });
  revalidatePath(`/admin/clienti/${id}`);
  revalidatePath("/admin/clienti");
}

export async function reinviaInvito(f: FormData) {
  await richiediAdmin();
  const email = s(f, "email");
  const id = s(f, "id");
  const sito = await indirizzoSito();
  const { error } = await supabaseAdmin().auth.admin.inviteUserByEmail(email, { redirectTo: `${sito}/auth/callback` });
  redirect(`/admin/clienti/${id}?ok=${error ? "gia-registrato" : "reinviato"}`);
}

/** Il tecnico sceglie una password per il cliente: poi il cliente entra con email e password. */
export async function impostaPassword(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  const password = s(f, "password");
  if (password.length < 6) redirect(`/admin/clienti/${id}?ok=password-corta`);
  const sb = supabaseAdmin();
  const { data: p } = await sb.from("profili").select("ruolo").eq("id", id).maybeSingle();
  if (!p || p.ruolo === "admin") redirect(`/admin/clienti/${id}`);
  const { error } = await sb.auth.admin.updateUserById(id, { password, email_confirm: true });
  redirect(`/admin/clienti/${id}?ok=${error ? "password-errore" : "password"}`);
}

/** Link di accesso da mandare al cliente (WhatsApp, SMS…). Vale una volta sola e scade in poche ore. */
export async function creaLinkAccesso(id: string): Promise<{ link?: string; errore?: string }> {
  await richiediAdmin();
  const sb = supabaseAdmin();
  const { data: p } = await sb.from("profili").select("email,ruolo").eq("id", id).maybeSingle();
  if (!p || p.ruolo === "admin") return { errore: "Cliente non trovato." };
  const redirectTo = `${await indirizzoSito()}/auth/callback`;
  let r = await sb.auth.admin.generateLink({ type: "magiclink", email: p.email, options: { redirectTo } });
  if (r.error) r = await sb.auth.admin.generateLink({ type: "invite", email: p.email, options: { redirectTo } });
  if (r.error || !r.data.properties?.action_link) return { errore: `Non riesco a creare il link: ${r.error?.message ?? "risposta vuota"}` };
  return { link: r.data.properties.action_link };
}

/** Un account che può già entrare ma non ha la scheda cliente: lo abilito (o gli sposto la scheda con la stessa email). */
export async function abilitaAccount(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  const sb = supabaseAdmin();
  const { data } = await sb.auth.admin.getUserById(id);
  const email = data?.user?.email?.toLowerCase();
  if (!email) redirect(`/admin/clienti?errore=${encodeURIComponent("Account non trovato.")}`);
  const spostata = await ricollegaScheda(id, email, true);
  if (!spostata) {
    const { error } = await sb.from("profili").insert({ id, email, nome: "", ruolo: "cliente", attivo: true, gettoni: 0 });
    if (error) redirect(`/admin/clienti?errore=${encodeURIComponent(error.message)}`);
    await sb.rpc("ricarica_gettoni", { p_cliente: id, p_quantita: 100, p_motivo: "Gettoni iniziali" });
  }
  revalidatePath("/admin/clienti");
  redirect(`/admin/clienti/${id}?ok=abilitato`);
}

// ---------- MACCHINE ----------

export async function aggiungiMacchina(f: FormData) {
  await richiediAdmin();
  const cliente = s(f, "cliente_id");
  await supabaseAdmin().from("macchine").insert({
    cliente_id: cliente,
    tipo: s(f, "tipo") || "trattore",
    marca: s(f, "marca"),
    modello: s(f, "modello"),
    anno: n(f, "anno"),
    matricola: s(f, "matricola") || null,
    guida_satellitare: s(f, "guida_satellitare") || null,
    note: s(f, "note") || null,
  });
  revalidatePath(`/admin/clienti/${cliente}`);
}

export async function eliminaMacchina(f: FormData) {
  await richiediAdmin();
  await supabaseAdmin().from("macchine").delete().eq("id", s(f, "id"));
  revalidatePath(`/admin/clienti/${s(f, "cliente_id")}`);
}

// ---------- CONVERSAZIONI / CASI ----------

export async function rispondiComeTecnico(f: FormData) {
  await richiediAdmin();
  const id = s(f, "conversazione_id");
  const testo = s(f, "testo");
  if (!testo) return;
  const sb = supabaseAdmin();
  await sb.from("messaggi").insert({ conversazione_id: id, ruolo: "tecnico", testo });
  await sb.from("conversazioni").update({ aggiornato_il: new Date().toISOString(), letta_dal_tecnico: true }).eq("id", id);
  revalidatePath(`/admin/conversazioni/${id}`);
}

export async function cambiaStatoCaso(f: FormData) {
  await richiediAdmin();
  const id = s(f, "conversazione_id");
  const stato = s(f, "stato");
  if (!["aperta", "al_tecnico", "risolta"].includes(stato)) return;
  const sb = supabaseAdmin();
  await sb.from("conversazioni").update({ stato, letta_dal_tecnico: true }).eq("id", id);
  if (stato === "risolta") {
    await sb.from("messaggi").insert({ conversazione_id: id, ruolo: "sistema", testo: "Il tecnico ha segnato il problema come risolto." });
  }
  revalidatePath(`/admin/conversazioni/${id}`);
  revalidatePath("/admin");
}

// ---------- ESPERIENZA ----------

export async function salvaEsperienza(f: FormData) {
  await richiediAdmin();
  const titolo = s(f, "titolo");
  const testo = s(f, "testo");
  if (!titolo || !testo) return;
  await supabaseAdmin().from("esperienze").insert({ titolo, testo, marca: s(f, "marca") || null, modelli: s(f, "modelli") || null });
  revalidatePath("/admin/esperienza");
  const torna = s(f, "torna");
  if (torna) redirect(torna + "?ok=esperienza");
}

/** Bozza preparata dall'AI dal caso: non salva nulla, la rilegge e salva il tecnico. */
export async function bozzaEsperienzaAI(conversazioneId: string): Promise<{ bozza?: BozzaEsperienza; errore?: string }> {
  await richiediAdmin();
  try {
    return { bozza: await riassumiCaso(conversazioneId) };
  } catch (e) {
    return { errore: spiegaErroreAnthropic(e) };
  }
}

export async function eliminaEsperienza(f: FormData) {
  await richiediAdmin();
  await supabaseAdmin().from("esperienze").delete().eq("id", s(f, "id"));
  revalidatePath("/admin/esperienza");
}

// ---------- DOCUMENTI ----------

export async function eliminaDocumento(f: FormData) {
  await richiediAdmin();
  const id = s(f, "id");
  const sb = supabaseAdmin();
  // cancella anche le immagini delle pagine, se ci sono
  for (let giro = 0; giro < 20; giro++) {
    const { data } = await sb.storage.from("foto").list(`manuali/${id}`, { limit: 1000 });
    if (!data?.length) break;
    await sb.storage.from("foto").remove(data.map((x) => `manuali/${id}/${x.name}`));
  }
  await sb.from("documenti").delete().eq("id", id);
  revalidatePath("/admin/manuali");
}

// ---------- ISTRUZIONI PER L'ASSISTENTE ----------

export async function salvaIstruzioni(f: FormData) {
  await richiediAdmin();
  const { salvaIstruzioniTesto } = await import("@/lib/istruzioni");
  await salvaIstruzioniTesto(s(f, "testo").slice(0, 20000));
  revalidatePath("/admin/istruzioni");
  redirect("/admin/istruzioni?salvato=1");
}

/** Byte occupati dalle immagini salvate delle pagine di un manuale (cartella manuali/<id> dell'archivio "foto"). */
async function fileImmagini(id: string) {
  const sb = supabaseAdmin();
  const tutti: { name: string; metadata?: { size?: number } | null }[] = [];
  for (let da = 0; da < 20000; da += 1000) {
    const { data } = await sb.storage.from("foto").list(`manuali/${id}`, { limit: 1000, offset: da });
    if (!data?.length) break;
    tutti.push(...data);
    if (data.length < 1000) break;
  }
  return tutti;
}

/** Spazio occupato su Supabase dalle immagini delle pagine, manuale per manuale. */
export async function spazioImmagini(ids: string[]): Promise<Record<string, { pagine: number; mb: number }>> {
  await richiediAdmin();
  const out: Record<string, { pagine: number; mb: number }> = {};
  await Promise.all(
    ids.map(async (id) => {
      const f = await fileImmagini(id);
      const byte = f.reduce((n, x) => n + (Number(x.metadata?.size) || 0), 0);
      out[id] = { pagine: f.length, mb: Math.round(byte / 1e5) / 10 };
    }),
  );
  return out;
}

/**
 * Cancella le immagini salvate delle pagine di un manuale per liberare spazio su Supabase.
 * Il testo resta; se il manuale è su Google Drive le pagine si continuano a vedere prendendole da lì.
 * Lo fa solo Aldo, premendo il pulsante e confermando.
 */
export async function togliImmagini(id: string): Promise<{ tolte: number; errore?: string }> {
  await richiediAdmin();
  const sb = supabaseAdmin();
  let tolte = 0;
  for (let giro = 0; giro < 40; giro++) {
    const { data } = await sb.storage.from("foto").list(`manuali/${id}`, { limit: 1000 });
    if (!data?.length) break;
    const { error } = await sb.storage.from("foto").remove(data.map((x) => `manuali/${id}/${x.name}`));
    if (error) return { tolte, errore: error.message };
    tolte += data.length;
  }
  const { error } = await sb.from("documenti").update({ immagini: false }).eq("id", id);
  revalidatePath("/admin/manuali");
  return { tolte, errore: error?.message };
}
