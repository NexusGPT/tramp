/**
 * The two screens this one links to, by the paths the lead fixed for the web app:
 * Check the document (lane web-v1-check-the-document) and Ask the supplier (a version 1 web screen still to come;
 * the link is kept so the action is never dead once that screen lands).
 */
export function checkPath(movementId: string, documentId: string): string {
  return `/payments/${encodeURIComponent(movementId)}/documents/${encodeURIComponent(documentId)}`;
}

export function askPath(movementId: string): string {
  return `/payments/${encodeURIComponent(movementId)}/ask`;
}
