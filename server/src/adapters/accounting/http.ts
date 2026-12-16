import { SoftwareError } from "./port.js";
import type { SoftwareLink } from "./port.js";

/** The fetch a connector uses: the global one in production, a recorded-reply one in the connector tests. */
export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body?: string | FormData | Uint8Array }) => Promise<Response>;

/** docs/spec/accounting-sync.md need N2: each software's request limits; a call that hangs fails the item instead. */
export const SOFTWARE_TIMEOUT_MS = 30_000;

export function timedFetch(fetcher: Fetcher = (url, init) => fetch(url, init as RequestInit)): Fetcher {
  return async (url, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SOFTWARE_TIMEOUT_MS);
    try {
      return await fetcher(url, { ...init, signal: controller.signal } as typeof init);
    } catch (error) {
      throw new SoftwareError(`the software could not be reached: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Reads a JSON answer; an HTTP error becomes a SoftwareError carrying the software's own words (shown on the row). */
export async function jsonOf(res: Response, what: string): Promise<unknown> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw new SoftwareError(`${what}: ${res.status} ${messageIn(body).slice(0, 300)}`);
  return body;
}

/** The human message inside a software's error body, whatever its shape. */
export function messageIn(body: unknown): string {
  if (typeof body === "string") return body;
  const b = body as Record<string, unknown> | null;
  const nested = (b?.error as Record<string, unknown> | undefined) ?? (b?.Fault as Record<string, unknown> | undefined);
  const candidates = [b?.Message, b?.message, nested?.message, (nested?.data as Record<string, unknown> | undefined)?.message, (nested?.Error as Array<{ Detail?: string }> | undefined)?.[0]?.Detail];
  const found = candidates.find((c) => typeof c === "string" && c.length > 0);
  return typeof found === "string" ? found : JSON.stringify(body ?? null);
}

/** The credential JSON of a link (Odoo {database, user, key}; the others {accessToken}); never logged. */
export function credentialOf(link: SoftwareLink): Record<string, string> {
  if (link.credential === null) throw new SoftwareError("the connection holds no credential: sign in again");
  try {
    return JSON.parse(link.credential) as Record<string, string>;
  } catch {
    throw new SoftwareError("the stored credential is not readable: sign in again");
  }
}

export function companyOf(link: SoftwareLink): string {
  if (link.remoteCompanyId === null) throw new SoftwareError("no company picked for this connection");
  return link.remoteCompanyId;
}

/** Decimal text to the number a JSON API takes ("1731.40" → 1731.4, "1000" → 1000); the text is built from minor units. */
export function amountNumber(decimal: string): number {
  if (!/^-?\d+(\.\d{1,3})?$/.test(decimal)) throw new SoftwareError(`not an amount: ${decimal}`);
  return Number(decimal);
}
