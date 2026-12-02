import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/server";
import { abilitaAccount, invitaCliente } from "../azioni";

export default async function Clienti({ searchParams }: { searchParams: Promise<{ errore?: string; q?: string }> }) {
  const { errore, q } = await searchParams;
  let query = supabaseAdmin().from("profili").select("*, macchine(id)").neq("ruolo", "admin").order("nome");
  if (q) query = query.or(`nome.ilike.%${q.replace(/[%,()]/g, "")}%,email.ilike.%${q.replace(/[%,()]/g, "")}%,azienda.ilike.%${q.replace(/[%,()]/g, "")}%`);
  // Account che possono fare l'accesso ma non hanno la scheda cliente (vedono "indirizzo non abilitato").
  // Le tre letture partono insieme invece che una dopo l'altra.
  const sb = supabaseAdmin();
  const [{ data }, { data: tutteSchede }, { data: lista }] = await Promise.all([
    query,
    sb.from("profili").select("id,email"),
    sb.auth.admin.listUsers({ page: 1, perPage: 200 }),
  ]);
  const clienti = data || [];
  const conScheda = new Set((tutteSchede || []).map((p) => p.id));
  const emailSchede = new Map((tutteSchede || []).map((p) => [String(p.email).toLowerCase(), p.id]));
  const senzaScheda = (lista?.users || []).filter((u) => !conScheda.has(u.id) && u.email);

  return (
    <div className="flex flex-col gap-5">
      <details className="scheda" open={clienti.length === 0 || !!errore}>
        <summary className="cursor-pointer text-lg font-bold">+ Invita un nuovo cliente</summary>
        {errore && <p className="mt-2 rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-700">{errore}</p>}
        <form action={invitaCliente} className="mt-3 grid gap-2 sm:grid-cols-2">
          <input name="nome" className="campo-input" placeholder="Nome e cognome" required />
          <input name="email" type="email" className="campo-input" placeholder="Email (riceverà l'invito)" required />
          <input name="telefono" className="campo-input" placeholder="Telefono" />
          <input name="azienda" className="campo-input" placeholder="Azienda agricola" />
          <select name="ruolo" className="campo-input" defaultValue="cliente">
            <option value="cliente">Cliente</option>
            <option value="collega">Collega tecnico</option>
          </select>
          <input name="gettoni" type="number" min={0} className="campo-input" defaultValue={100} placeholder="Gettoni iniziali" />
          <input name="motivo_gettoni" className="campo-input sm:col-span-2" placeholder="Motivo gettoni (es. Vendita Fendt 724 - fattura 123)" defaultValue="Regalo alla vendita del trattore" />
          <div className="pt-2 text-sm font-semibold text-slate-700 sm:col-span-2">Prima macchina (facoltativa)</div>
          <input name="marca" list="marche-note" className="campo-input" placeholder="Marca (es. Fendt)" />
          <input name="modello" list="modelli-noti" className="campo-input" placeholder="Modello (es. 724 Vario)" />
          <input name="anno" type="number" className="campo-input" placeholder="Anno" />
          <input name="matricola" className="campo-input" placeholder="Matricola / telaio" />
          <input name="guida_satellitare" className="campo-input sm:col-span-2" placeholder="Guida satellitare (es. Trimble GFX-750 + NAV-900, RTK)" />
          <button className="bottone sm:col-span-2">Invia invito</button>
        </form>
      </details>

      {senzaScheda.length > 0 && (
        <div className="scheda flex flex-col gap-2 border-amber-300 bg-amber-50">
          <div className="font-semibold">⚠️ Account che non riescono a entrare</div>
          <p className="text-sm text-slate-700">
            Queste email hanno un account ma nessuna scheda cliente: chi le usa vede &quot;indirizzo non abilitato&quot;. Premi
            &quot;Abilita&quot; per farli entrare.
          </p>
          {senzaScheda.map((u) => (
            <form key={u.id} action={abilitaAccount} className="flex flex-wrap items-center gap-2 border-t border-amber-200 pt-2">
              <input type="hidden" name="id" value={u.id} />
              <span className="min-w-0 flex-1 truncate text-sm">
                {u.email}
                {emailSchede.has(u.email!.toLowerCase()) && <span className="text-slate-600"> (ha già una scheda: la collego)</span>}
              </span>
              <button className="bottone">Abilita</button>
            </form>
          ))}
        </div>
      )}

      <form className="flex gap-2">
        <input name="q" defaultValue={q} className="campo-input" placeholder="Cerca per nome, email, azienda" />
        <button className="bottone-secondario">Cerca</button>
      </form>

      <div className="flex flex-col gap-2">
        {clienti.map((c) => (
          <Link key={c.id} href={`/admin/clienti/${c.id}`} className="scheda flex items-center gap-3 hover:bg-tenue">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">
                {c.nome || c.email} {c.ruolo === "collega" && <span className="ml-1 rounded bg-tenue px-1.5 text-xs">collega</span>}
                {!c.attivo && <span className="ml-1 rounded bg-red-100 text-red-800 px-1.5 text-xs">bloccato</span>}
              </div>
              <div className="truncate text-sm text-slate-600">
                {c.azienda ? `${c.azienda} · ` : ""}
                {c.email} · 🚜 {(c.macchine as unknown[]).length}
              </div>
            </div>
            <div className={`rounded-full px-3 py-1 text-sm font-semibold ${c.gettoni <= 5 ? "bg-red-100 text-red-700" : "bg-tenue"}`}>🎟️ {c.gettoni}</div>
          </Link>
        ))}
        {clienti.length === 0 && <p className="text-slate-600">Nessun cliente ancora.</p>}
      </div>
    </div>
  );
}
