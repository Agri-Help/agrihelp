import { headers } from "next/headers";

/**
 * Indirizzo pubblico dell'app (es. https://agrihelp-khaki.vercel.app).
 * Usa NEXT_PUBLIC_SITE_URL se c'è, altrimenti lo ricava dalla richiesta in corso:
 * così i link nelle email riportano sempre a questa app.
 */
export async function indirizzoSito(): Promise<string> {
  const fisso = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(fisso)) return fisso;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    if (host) {
      const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
      return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
    }
  } catch {
    // fuori da una richiesta
  }
  return process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
}
