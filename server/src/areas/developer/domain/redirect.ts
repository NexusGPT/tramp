/**
 * Redirect addresses (section 7.5 rules): https only, except `http://localhost` and `http://127.0.0.1`; at consent
 * the address must match a registered one exactly, character for character.
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Why `uri` cannot be a redirect address, or null when it can. */
export function redirectProblem(uri: string): string | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return "not an address";
  }
  if (url.hash !== "") return "an address with a #fragment";
  if (url.protocol === "https:") return null;
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) return null;
  return "https only (http only for localhost and 127.0.0.1)";
}

/** Exact match against the registered list: no prefix match, no case folding, no trailing-slash tolerance. */
export function isRegisteredRedirect(registered: readonly string[] | null, uri: string): boolean {
  return registered !== null && registered.includes(uri);
}

/**
 * Where a consent may send its code (DEV-32, ruling 5.12): an address the app registered, or, for tramp's built-in MCP
 * and CLI apps (a custom MCP client or gateway), an address on the organisation's allowlist. Exact match only.
 */
export function redirectAllowed(app: { builtin: string | null; redirectUris: readonly string[] | null }, organisationList: readonly string[], uri: string): boolean {
  return isRegisteredRedirect(app.redirectUris, uri) || (app.builtin !== null && organisationList.includes(uri));
}
