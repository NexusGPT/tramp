import { timingSafeEqual } from "node:crypto";
import type { CoreDatabase } from "../../core/index.js";
import { openSecret, sealSecret, newToken } from "./secret-box.js";
import { storeCall } from "./stores/store-call.js";

/**
 * SCIM 2.0 (RFC 7643, 7644; SEC-51). The token of a `scim` connection is "<connection id>.<secret>": the id finds the
 * connection, the secret is compared with its sealed copy in constant time. A disconnected connection, an unknown id
 * or a wrong secret answer 401. Every query runs in the token's organisation only (H15).
 */
export class ScimError extends Error {
  constructor(readonly status: number, detail: string, readonly scimType?: string) {
    super(detail);
  }
  body(): Record<string, unknown> {
    return { schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: String(this.status), detail: this.message, ...(this.scimType ? { scimType: this.scimType } : {}) };
  }
}

/** The organisation a SCIM bearer token acts for. */
export async function scimOrganisationOf(db: CoreDatabase, key: Buffer, authorization: string | undefined): Promise<string> {
  const token = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? "")?.[1] ?? "";
  const [connectionId, secret] = token.split(".");
  if (!connectionId || !secret || !/^con_[0-9a-z]{6,40}$/.test(connectionId)) throw new ScimError(401, "a SCIM bearer token is needed");
  const row = await storeCall("connection (kind scim)", async () =>
    (await db.pool.query<{ organisation_id: string | null; secret_ciphertext: string | null }>(`SELECT organisation_id, secret_ciphertext FROM connection WHERE id = $1 AND kind = 'scim' AND state = 'connected'`, [connectionId])).rows[0],
  );
  if (!row || row.organisation_id === null || row.secret_ciphertext === null) throw new ScimError(401, "this SCIM token is unknown or revoked");
  let stored: string;
  try {
    stored = openSecret(key, row.secret_ciphertext);
  } catch {
    throw new ScimError(401, "this SCIM token is unknown or revoked");
  }
  const a = Buffer.from(stored);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ScimError(401, "this SCIM token is unknown or revoked");
  return row.organisation_id;
}

/** For the part that connects a `scim` connection: the token shown ONCE, and the sealed secret it stores. */
export function issueScimToken(key: Buffer, connectionId: string): { token: string; secretCiphertext: string } {
  const secret = newToken();
  return { token: `${connectionId}.${secret}`, secretCiphertext: sealSecret(key, secret) };
}

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  status: string;
}

export function scimUserOf(p: PersonRow): Record<string, unknown> {
  const [given, ...rest] = p.name.split(" ");
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: p.id,
    userName: p.email,
    name: { formatted: p.name, givenName: given ?? p.name, familyName: rest.join(" ") },
    emails: [{ value: p.email, primary: true }],
    active: p.status === "active" || p.status === "invited",
    meta: { resourceType: "User", location: `/scim/v2/Users/${p.id}` },
  };
}
