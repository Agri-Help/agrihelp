# AgriHelp: come metterla online

Questa guida è per te, Aldo. Non serve saper programmare: sono circa 30–40 minuti, una volta sola.
Ti servono tre account a tuo nome: **Supabase** (il database), **Anthropic** (l'intelligenza artificiale) e **Vercel** (dove gira l'app). Più **GitHub**, dove sta il codice.

---

## 1. Supabase: il database

1. Vai su <https://supabase.com>, crea un account e poi **New project**.
   - Nome: `agrihelp` · Regione: **Central EU (Frankfurt)** · scegli una password e salvala.
2. Quando il progetto è pronto, a sinistra apri **SQL Editor → New query**.
   Copia tutto il contenuto del file `supabase/migrations/0001_agrihelp.sql`, incollalo e premi **Run**. Deve dire "Success".
3. **Authentication → Sign In / Providers**:
   - **disattiva** "Allow new users to sign up" (così entra solo chi inviti tu);
   - lascia attivo **Email**.
4. **Invio delle email (obbligatorio)**: senza questo passaggio Supabase manda le email solo a te, e i clienti non ricevono né l'invito né il codice. Usiamo **Brevo**, che è gratis fino a 300 email al giorno.
   - Crea l'account su <https://www.brevo.com>.
   - **Senders & IP → Senders → Add a sender**: nome `AgriHelp`, email del tuo dominio (es. `assistenza@gennariapp.com`; meglio non una @gmail.com, finirebbe nello spam). Conferma l'email che ti arriva. Se Brevo te lo propone, autentica anche il dominio (Domains): migliora la consegna.
   - **SMTP & API → SMTP → Generate a new SMTP key**: copia la chiave e annota il **Login** che vedi nella stessa pagina.
   - In Supabase: **Authentication → Emails → Set up SMTP** e compila:
     Sender email = l'email del punto sopra · Sender name = `AgriHelp` · Host = `smtp-relay.brevo.com` · Port = `587` · Username = il Login di Brevo · Password = la chiave SMTP. Salva.
   - **Authentication → Rate Limits**: porta "emails per hour" a 100.
   - Ora in **Authentication → Emails** puoi modificare i modelli:
     - **Magic Link**: oggetto `Il tuo codice AgriHelp`, corpo = contenuto del file `supabase/email/accesso.html`;
     - **Invite user**: oggetto `Sei invitato in AgriHelp`, corpo = contenuto del file `supabase/email/invito.html`.
5. **Authentication → Users → Add user → Create new user**: metti **la tua email**, spunta "Auto confirm". Sarai l'amministratore.
6. **Project Settings → API**: tieni aperta questa pagina, ti servono 3 valori:
   - Project URL
   - `anon` `public` key
   - `service_role` key (è segreta: non mandarla a nessuno)

## 2. Anthropic: l'assistente

1. Vai su <https://console.anthropic.com>, crea l'account, inserisci i dati di fatturazione e carica un credito (per iniziare bastano 20–50 €).
2. **API Keys → Create Key** → copiala.
3. Consiglio: in **Limits** metti un tetto di spesa mensile, così sei tranquillo.

Una domanda costa indicativamente pochi centesimi (di più se ci sono foto). Il modello predefinito è il più capace; se vuoi spendere meno, in Vercel puoi mettere `CLAUDE_MODEL=claude-sonnet-5-5`.

## 3. Vercel: l'app online

1. Vai su <https://vercel.com>, entra **con GitHub**.
2. **Add New → Project** → scegli il repository `agrihelp` → **Import**.
3. Apri **Settings → Environments → Production → Environment Variables** e aggiungi (nome = valore):

| Nome | Valore |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL di Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | chiave `anon` |
| `SUPABASE_SERVICE_ROLE_KEY` | chiave `service_role` |
| `ANTHROPIC_API_KEY` | la chiave di Anthropic |
| `ADMIN_EMAIL` | la tua email (la stessa del punto 1.5) |
| `NOME_TECNICO` | `Aldo` |
| `NEXT_PUBLIC_TELEFONO_TECNICO` | il tuo numero, es. `+393331234567` |
| `NEXT_PUBLIC_SITE_URL` | l'indirizzo che ti dà Vercel, es. `https://agrihelp.vercel.app` |

4. **Deploy**. Dopo un paio di minuti hai l'indirizzo dell'app.
5. Torna in Supabase → **Authentication → URL Configuration**:
   - **Site URL** = l'indirizzo di Vercel;
   - **Redirect URLs** → aggiungi `https://IL-TUO-INDIRIZZO/auth/callback`.

Se più avanti vuoi un dominio tuo (es. `app.agrihelp.it`), si aggiunge in Vercel → Settings → Domains.

## 4. Primo accesso

1. Apri l'indirizzo dal telefono, scrivi la tua email, inserisci il codice che ti arriva. In alternativa tocca "Entra con la password" e usa la password che hai impostato per il tuo utente in Supabase.
2. Entri nel **Pannello tecnico**. Da lì:
   - **Clienti → Invita un nuovo cliente**: nome, email, telefono, gettoni (100 alla vendita) e la sua prima macchina. Il cliente riceve un'email e entra con un tocco.
   - **Manuali**: scegli i PDF e premi "Indicizza". L'assistente li userà subito.
   - **La mia esperienza**: scrivi i trucchi che sai solo tu. L'assistente li legge prima dei manuali.
   - **Casi**: qui arrivano le richieste "passa al tecnico". Puoi rispondere in chat, chiamare, aprire WhatsApp, segnare come risolto e salvare la soluzione nella tua esperienza.
3. "Prova la chat" in alto ti fa usare l'app come un cliente (tu non consumi gettoni).

Sul telefono: apri l'indirizzo nel browser → menu → **Aggiungi a schermata Home**. Diventa un'icona come un'app.

## 5. Facoltativo: avviso su Telegram quando un caso passa a te

1. Su Telegram scrivi a **@BotFather** → `/newbot` → scegli un nome → ti dà un **token**.
2. Scrivi un messaggio qualsiasi al tuo nuovo bot.
3. Apri `https://api.telegram.org/botIL_TOKEN/getUpdates` e cerca `"chat":{"id":NUMERO` → quel numero è il **chat id**.
4. In Vercel aggiungi `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, poi **Redeploy**.

## 6. Manuali da Google Drive (dall'app, senza scaricarli)

Si fa una volta sola. Dopo, in **Admin → Manuali → Manuali da Google Drive** vedi tutti i PDF della cartella, scegli quali importare (con o senza immagini delle pagine) e l'app li legge direttamente da Drive.

**A. Prepara la cartella su Drive**

1. Su Google Drive crea una cartella, per esempio **AgriDiag manuali**.
2. Dentro crea una sottocartella per marca (`McCormick`, `Bobcat`, `Trimble`…). Se vuoi, dentro la marca una sottocartella per modello. La prima sottocartella diventa la **marca**, la seconda il **modello**.
3. Metti i PDF nelle cartelle giuste (puoi spostarli, non serve copiarli).

**B. Crea la «chiave» dell'app su Google Cloud** (gratis)

1. Apri <https://console.cloud.google.com> con lo stesso account Google di Drive.
2. In alto, accanto al logo, clicca il menu dei progetti → **Nuovo progetto** → nome `AgriDiag` → **Crea**. Controlla che in alto ci sia scritto AgriDiag.
3. Nella barra di ricerca in alto scrivi **Google Drive API** → aprila → **Abilita**.
4. Nella barra di ricerca scrivi **Account di servizio** (Service accounts) → **+ Crea account di servizio** → nome `agridiag-manuali` → **Crea e continua** → **Fine** (i ruoli non servono).
5. Clicca sull'account appena creato → scheda **Chiavi** → **Aggiungi chiave → Crea nuova chiave → JSON → Crea**. Il browser scarica un file `.json`: è la chiave, non mandarla a nessuno.
   - Se Google dice che la creazione di chiavi è disattivata ("disableServiceAccountKeyCreation"), l'account è aziendale: serve che l'amministratore la permetta, oppure usa un account Gmail personale.

**C. Incolla la chiave su Vercel**

1. Apri il file `.json` scaricato con Blocco note (Windows) o TextEdit (Mac), seleziona tutto e copia.
2. Vercel → progetto → **Settings → Environment Variables** → nome `GOOGLE_SERVICE_ACCOUNT_JSON`, valore: incolla tutto → **Save**.
3. **Deployments → ⋯ → Redeploy**. In `/stato` la voce `GOOGLE_SERVICE_ACCOUNT_JSON` diventa ✅.

**D. Condividi la cartella con l'app**

1. Nell'app vai su **Admin → Manuali → Apri la cartella di Google Drive**: ti mostra un indirizzo tipo `agridiag-manuali@agridiag-….iam.gserviceaccount.com` con il tasto **Copia**.
2. Su Drive: tasto destro sulla cartella **AgriDiag manuali → Condividi** → incolla l'indirizzo → ruolo **Visualizzatore** → togli la spunta "Invia notifica" → **Condividi**.
3. Torna nell'app e premi **Aggiorna elenco**: compaiono i PDF divisi per marca.

**Come si usa**

- Spunta i manuali (o una marca intera), scegli **Testo e immagini** o **Solo testo**, premi **Importa**. Lascia aperta la pagina finché finisce: il lavoro lo fa il tuo browser.
- I manuali importati vanno in **Da riordinare** con la proposta di nome e categoria: controlla e conferma come al solito.
- Per un manuale già caricato senza immagini che sta su Drive c'è il pulsante **🖼️ Aggiungi immagini da Drive**.
- Spazio: le immagini occupano circa 0,15 MB a pagina. Il piano gratuito di Supabase (1 GB) basta per circa 30-40 manuali con immagini; il solo testo occupa pochissimo.
- I PDF scansionati (solo immagini, senza testo) vengono rifiutati: per quelli servirà il riconoscimento del testo (OCR).

In alternativa c'è ancora lo script da computer `scripts/importa-drive.mjs` (solo testo): vedi le istruzioni in cima al file.

---

## 7. Aggiornamento: categorie dei manuali (novembre 2026)

1. In Supabase apri **SQL Editor → New query**, incolla tutto il file `supabase/migrations/0002_categorie_manuali.sql` e premi **Run**. Non cancella nessun dato e si può rieseguire.
2. Nel pannello apri **Manuali**: in alto trovi il riquadro **Da riordinare**. Premi **Prepara le proposte**: l'assistente legge la copertina di ogni manuale e propone nome, categoria (Trattori, Attrezzature, Telescopici, Mietitrebbie e raccolta, Guida satellitare e GPS, Altro), marca, modello e tipo.
3. Controlla le proposte, correggi se serve e premi **Conferma** (o **Conferma tutte**). Finché non confermi, nessun dato cambia.
4. I manuali nuovi ricevono la proposta in automatico subito dopo il caricamento.

Ogni proposta è una piccola domanda all'assistente: costa pochi centesimi per manuale.

## 8. Aggiornamento: immagini dei manuali (novembre 2026)

1. In Supabase apri **SQL Editor → New query**, incolla tutto il file `supabase/migrations/0003_immagini_manuali.sql` e premi **Run**.
2. Quando carichi un manuale scegli **Testo e immagini delle pagine**: l'app salva anche una foto di ogni pagina (circa 60-150 KB a pagina).
3. Per un manuale già caricato, nella pagina Manuali premi **🖼️ Aggiungi immagini** e scegli di nuovo lo stesso PDF.
4. In chat l'assistente mostra al massimo 3 pagine per risposta, solo quelle utili (procedure, disegni, schemi).

Spazio: il piano gratuito di Supabase ha 1 GB per i file, cioè circa 30-40 manuali da 300 pagine con immagini.

## Come funziona, in breve

- **Gettoni**: ogni domanda del cliente scala 1 gettone. Se l'assistente va in errore il gettone viene restituito. "Passa al tecnico" non costa gettoni. Lo storico movimenti per cliente è nella sua scheda (utile per le fatture).
- **Accesso**: entra solo chi inviti tu. Se blocchi un cliente, non entra più anche se ha ancora gettoni.
- **Manuali**: i PDF non vengono caricati né mostrati ai clienti. L'app salva il testo pagina per pagina e l'assistente cita solo brevi frasi con titolo e pagina.
- **Foto**: restano in un archivio privato; le vedete solo il cliente e tu.
- **Audio**: il microfono usa la dettatura del telefono (italiano). Ogni risposta ha il pulsante 🔊 per sentirla ad alta voce.
