/** Mostrato subito quando si cambia pagina nel pannello, mentre i dati arrivano dal server. */
export default function Caricamento() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Caricamento">
      <div className="mb-2 h-7 w-48 animate-pulse rounded-lg bg-tenue" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="scheda">
          <div className="h-4 w-2/5 animate-pulse rounded bg-tenue" />
          <div className="mt-2 h-4 w-4/5 animate-pulse rounded bg-tenue" />
        </div>
      ))}
    </div>
  );
}
