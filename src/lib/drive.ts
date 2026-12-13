// SOLO SERVER: collegamento a Google Drive con un "account di servizio" (sola lettura).
// La chiave JSON dell'account va incollata intera in Vercel nella variabile GOOGLE_SERVICE_ACCOUNT_JSON.
// L'app vede solo le cartelle che Aldo condivide con l'email dell'account di servizio.
import { createSign } from "node:crypto";

type Chiave = { client_email: string; private_key: string };

const CARTELLA = "application/vnd.google-apps.folder";
const PDF = "application/pdf";

/** Pulisce il testo incollato su Vercel (nome ripetuto, virgolette, base64). */
function testoChiave(): string {
  let s = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "").trim();
  s = s.replace(/^GOOGLE_SERVICE_ACCOUNT_JSON\s*=\s*/, "").replace(/^['"`]+|['"`]+$/g, "").trim();
  if (s && !s.includes("{") && /^[A-Za-z0-9+/=\s_-]+$/.test(s)) {
    const d = Buffer.from(s, "base64").toString("utf8").trim();
    if (d.includes("{")) s = d;
  }
  return s;
}

/**
 * Legge la chiave JSON, tollerante a come è stata incollata: testo in più prima o dopo,
 * virgolette, base64, a capo veri o scritti come \n dentro la chiave privata.
 */
export function chiaveDrive(): Chiave | null {
  const s = testoChiave();
  if (!s) return null;
  const inizio = s.indexOf("{");
  const fine = s.lastIndexOf("}");
  const json = inizio >= 0 && fine > inizio ? s.slice(inizio, fine + 1) : s;
  try {
    const j = JSON.parse(json);
    if (j.client_email && j.private_key) {
      return { client_email: String(j.client_email), private_key: String(j.private_key).replace(/\\n/g, "\n") };
    }
  } catch {
    // proseguo con la lettura "a pezzi" qui sotto
  }
  // ultima prova: cerco i due pezzi che servono anche se il JSON è rovinato (es. a capo veri)
  const email = s.match(/"client_email"\s*:\s*"([^"]+)"/)?.[1];
  const chiave = s.match(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/)?.[0];
  if (!email || !chiave) return null;
  const corpo = chiave
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "")
    .replace(/\\n|\s/g, "");
  const righe = corpo.match(/.{1,64}/g) || [];
  return { client_email: email, private_key: `-----BEGIN PRIVATE KEY-----\n${righe.join("\n")}\n-----END PRIVATE KEY-----\n` };
}

/** Perché la chiave non si legge (per la pagina /stato), senza mostrarne il contenuto. */
export function diagnosiChiaveDrive(): string {
  const s = testoChiave();
  if (!s) return "manca";
  if (chiaveDrive()) return "ok";
  const pezzi = [
    `${s.length} caratteri`,
    s.includes("{") ? "contiene {" : "senza { (forse è stato incollato il nome del file invece del contenuto)",
    s.includes("client_email") ? "con client_email" : "senza client_email",
    s.includes("PRIVATE KEY") ? "con private_key" : "senza private_key",
  ];
  return `non leggibile: ${pezzi.join(", ")}`;
}

let gettone: { valore: string; scade: number } | null = null;

/** Gettone d'accesso Google (vale un'ora, tenuto in memoria). */
async function accesso(): Promise<string> {
  if (gettone && gettone.scade > Date.now() + 60_000) return gettone.valore;
  const k = chiaveDrive();
  if (!k) throw new Error("Google Drive non è collegato (manca GOOGLE_SERVICE_ACCOUNT_JSON su Vercel)");
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const ora = Math.floor(Date.now() / 1000);
  const corpo = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: k.client_email,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: ora,
    exp: ora + 3600,
  })}`;
  let firma: string;
  try {
    firma = createSign("RSA-SHA256").update(corpo).sign(k.private_key, "base64url");
  } catch {
    throw new Error("La chiave Google incollata su Vercel non è valida: ricopia tutto il contenuto del file JSON");
  }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${corpo}.${firma}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error(`Google ha rifiutato la chiave (${j.error_description || j.error || r.status}): forse è stata cancellata, creane una nuova`);
  }
  gettone = { valore: j.access_token, scade: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return gettone.valore;
}

async function api(percorso: string, parametri: Record<string, string>, intestazioni: Record<string, string> = {}) {
  const url = `https://www.googleapis.com/drive/v3/${percorso}?${new URLSearchParams({ supportsAllDrives: "true", ...parametri })}`;
  return fetch(url, { headers: { authorization: `Bearer ${await accesso()}`, ...intestazioni } });
}

async function spiegaErrore(r: Response): Promise<Error> {
  const j = await r.json().catch(() => ({}));
  const m: string = j?.error?.message || String(r.status);
  if (/has not been used|is disabled|accessNotConfigured/i.test(m)) {
    return new Error("In Google Cloud va attivata la «Google Drive API» per questo progetto (poi aspetta 2 minuti e riprova)");
  }
  if (r.status === 404) return new Error("File non trovato: la cartella è condivisa con l'indirizzo dell'app?");
  return new Error(`Errore da Google Drive: ${m}`);
}

type FileDrive = { id: string; name: string; mimeType: string; size?: string; webViewLink?: string };

async function elencaFigli(q: string): Promise<FileDrive[]> {
  const tutti: FileDrive[] = [];
  let pageToken = "";
  do {
    const r = await api("files", {
      q,
      fields: "nextPageToken, files(id, name, mimeType, size, webViewLink)",
      pageSize: "1000",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    if (!r.ok) throw await spiegaErrore(r);
    const j = await r.json();
    tutti.push(...(j.files || []));
    pageToken = j.nextPageToken || "";
  } while (pageToken);
  return tutti.sort((a, b) => a.name.localeCompare(b.name, "it", { numeric: true }));
}

export type PdfDrive = { id: string; nome: string; mb: number; percorso: string[]; link: string };

/**
 * Tutti i PDF nelle cartelle condivise con l'app (anche dentro le sottocartelle).
 * Il percorso parte dalla cartella condivisa: la prima sottocartella è la marca, la seconda il modello.
 */
export async function elencaPdf(): Promise<{ cartelle: string[]; pdf: PdfDrive[] }> {
  const radici = await elencaFigli("sharedWithMe = true and trashed = false");
  const pdf: PdfDrive[] = [];
  const cartelle: string[] = [];
  const visti = new Set<string>();
  const aggiungi = (f: FileDrive, percorso: string[]) => {
    if (f.mimeType !== PDF || visti.has(f.id)) return;
    visti.add(f.id);
    pdf.push({
      id: f.id,
      nome: f.name,
      mb: Math.round((Number(f.size || 0) / 1e6) * 10) / 10,
      percorso,
      link: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
    });
  };
  const cammina = async (id: string, percorso: string[], profondita: number) => {
    if (profondita > 6) return;
    for (const f of await elencaFigli(`'${id}' in parents and trashed = false`)) {
      if (f.mimeType === CARTELLA) await cammina(f.id, [...percorso, f.name], profondita + 1);
      else aggiungi(f, percorso);
    }
  };
  for (const r of radici) {
    if (r.mimeType === CARTELLA) {
      cartelle.push(r.name);
      await cammina(r.id, [], 0);
    } else aggiungi(r, []);
  }
  return { cartelle, pdf };
}

/** Un pezzo di un PDF (al massimo qualche MB alla volta: Vercel non manda risposte più grandi di 4,5 MB). */
export async function pezzoPdf(id: string, inizio: number, fine: number) {
  const r = await api(`files/${encodeURIComponent(id)}`, { alt: "media" }, { range: `bytes=${inizio}-${fine}` });
  if (!r.ok) throw await spiegaErrore(r);
  return r;
}

/**
 * Gettone d'accesso (sola lettura, vale meno di un'ora) e grandezza di un PDF, da dare al browser:
 * così il browser scarica i pezzi del PDF DIRETTAMENTE da Google, senza farli passare da Vercel
 * (il traffico dei manuali consumava i 10 GB al mese del piano gratuito di Vercel).
 */
export async function accessoDiretto(id: string): Promise<{ gettone: string; scade: number; dimensione: number }> {
  const r = await api(`files/${encodeURIComponent(id)}`, { fields: "size" });
  if (!r.ok) throw await spiegaErrore(r);
  const j = await r.json().catch(() => ({}));
  const valore = await accesso();
  return { gettone: valore, scade: gettone?.scade ?? Date.now() + 30 * 60_000, dimensione: Number(j.size) || 0 };
}
