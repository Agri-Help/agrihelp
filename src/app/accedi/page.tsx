import { LogoCompleto } from "@/components/Logo";
import ModuloAccesso from "./ModuloAccesso";
import { supabaseUrl, supabaseAnonKey } from "@/lib/supabase/config";
import { supabaseSessione } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Accedi({ searchParams }: { searchParams: Promise<{ errore?: string }> }) {
  const { errore } = await searchParams;
  // Se l'indirizzo non è abilitato, mostro con quale email si è entrati (spesso è un'altra casella)
  let emailCollegata = "";
  if (errore === "non-autorizzato") {
    const { data } = await (await supabaseSessione()).auth.getUser();
    emailCollegata = data.user?.email ?? "";
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col">
      <div className="flex flex-1 flex-col gap-5 px-5 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
        <LogoCompleto className="mx-auto w-52" />
        <div className="text-center">
          <h1 className="sr-only">AgriDiag</h1>
          <p className="text-sm text-slate-600">Assistenza per trattori e guide satellitari</p>
        </div>
        {errore === "non-autorizzato" && (
          <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
            {emailCollegata ? (
              <>
                L&apos;indirizzo <b>{emailCollegata}</b> non è tra i clienti abilitati. Controlla di usare la stessa email a cui è
                arrivato l&apos;invito, oppure contatta il tecnico.
              </>
            ) : (
              <>Questo indirizzo non è abilitato. AgriDiag è riservato ai clienti invitati: contatta il tecnico.</>
            )}
          </p>
        )}
        {emailCollegata && (
          <form action="/esci" method="post">
            <button className="bottone-secondario w-full">Esci da {emailCollegata} e riprova</button>
          </form>
        )}
        {errore === "link" && (
          <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">Il link è scaduto o non è valido. Richiedi un nuovo codice.</p>
        )}
        <ModuloAccesso url={supabaseUrl()} chiave={supabaseAnonKey()} />
      </div>
    </main>
  );
}
