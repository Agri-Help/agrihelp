/** Ricava l'id del file da un link di Google Drive (…/file/d/ID/… oppure …?id=ID). Vale anche nel browser. */
export function idDaLinkDrive(link: string | null | undefined): string | null {
  if (!link) return null;
  const m = link.match(/\/d\/([\w-]{20,})/) || link.match(/[?&]id=([\w-]{20,})/);
  return m ? m[1] : null;
}
