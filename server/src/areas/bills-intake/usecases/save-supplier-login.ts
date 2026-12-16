import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { newV2Id } from "../store.js";
import { partsOf } from "./kit.js";

/**
 * PUT /v1/bill-intake/logins/{supplierId} (saveSupplierLogin): `supplier_login` (bill-pay.md:404) keeps the url, the
 * user name and `secret_ref`, a key in a secret store, NEVER the secret. tramp has no secret store port yet (core
 * seam): until it lands the secret is sealed with AES-256-GCM under a key derived (HKDF-SHA256) from the service's
 * configured TRAMP_SECRET_KEY (env.ts: "seals stored secrets"), and the sealed bytes sit in the file store under
 * `secret_ref`. With no key set the request answers 501 not_built. The answer, the log and every screen hold no secret.
 */
export const SaveLoginBody = z.object({ url: z.string().url().max(500), username: z.string().trim().min(1).max(200), secret: z.string().min(1).max(500) }).strict();

const INFO = "tramp supplier_login secret v1";

export async function saveSupplierLogin(ctx: UseCaseContext, supplierId: string, body: z.infer<typeof SaveLoginBody>) {
  const master = ctx.env.TRAMP_SECRET_KEY;
  if (master === undefined) throw new ApiFailure("not_built", "no secret key: tramp seals supplier logins only once TRAMP_SECRET_KEY is set");
  const { session, sql } = partsOf(ctx);
  const existing = (await sql<{ id: string; secret_ref: string }>(`SELECT id, secret_ref FROM supplier_login WHERE organisation_id = $1 AND supplier_id = $2`, [session.organisationId, supplierId]))[0];
  const id = existing?.id ?? newV2Id("slg");
  const ref = existing?.secret_ref ?? `secrets/${session.organisationId}/supplier-login/${id}.bin`;
  const key = keyOf(master, session.organisationId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const sealed = Buffer.concat([iv, cipher.update(body.secret, "utf8"), cipher.final(), cipher.getAuthTag()]);
  await ctx.ports.files.put({ key: ref, bytes: new Uint8Array(sealed), contentType: "application/octet-stream" });
  const rows = await sql<{ id: string; url: string; username: string }>(
    `INSERT INTO supplier_login (id, organisation_id, supplier_id, portal_url, username, secret_ref) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET portal_url = EXCLUDED.portal_url, username = EXCLUDED.username RETURNING id, portal_url AS url, username`,
    [id, session.organisationId, supplierId, body.url, body.username, ref],
  );
  return { ...rows[0], supplierId, stored: true };
}

const keyOf = (master: string, organisationId: string) => Buffer.from(hkdfSync("sha256", master, organisationId, INFO, 32));

/** Opens a sealed supplier login (the link job's read): AES-256-GCM, so a wrong key or a changed byte throws. */
export function openSupplierSecret(master: string, organisationId: string, sealed: Uint8Array): string {
  const b = Buffer.from(sealed);
  const decipher = createDecipheriv("aes-256-gcm", keyOf(master, organisationId), b.subarray(0, 12));
  decipher.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([decipher.update(b.subarray(12, b.length - 16)), decipher.final()]).toString("utf8");
}
