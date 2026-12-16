/**
 * The extension sends tramp a host name only, never a page address (extension.md section 7, H12): no scheme, no
 * path, no query, no port, no user part. A value carrying any of them is refused before anything reads it.
 */
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The host in lower case without a leading `www.`, or null when the value is more than a host name. */
export function hostOnly(value: string): string | null {
  const host = value.trim().toLowerCase();
  if (!HOST.test(host)) return null;
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** True when `host` is `site` or one of its sub-domains (`checkout.bol.com` is on `bol.com`). */
export function onSite(host: string, site: string): boolean {
  return host === site || host.endsWith(`.${site}`);
}

/** The first site of the list the host is on, or null. */
export function siteOf(host: string, sites: readonly string[]): string | null {
  return sites.find((s) => onSite(host, s)) ?? null;
}
