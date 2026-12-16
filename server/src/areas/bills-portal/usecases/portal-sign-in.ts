/**
 * The portal sign-in (bill-pay.md section 6: `POST /v1/portal/auth/code`, `POST /v1/portal/auth/session`, "as version
 * 1 sign-in", a portal session of audience `portal`). createCode answers {sent:true} for every address, known or not
 * (no account listing), and mails a code only to an address the portal knows; the mail names no organisation.
 * createSession answers a wrong code and an unknown address alike: 400 invalid. The session, the portal people it
 * makes, the suppliers' portal state and one event row per portal person are written in the code's transaction.
 */
import { dbOf, SESSION_DAYS } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { brusselsDateTime } from "../../../ports/clock.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { normalEmail } from "../../../usecases/request-code.js";
import { portalCodeKey, sendPortalCode, usePortalCode, wrongCode } from "../adapters/portal-codes.js";
import { knownToPortal, openPortalPeople } from "../adapters/portal-people.js";
import { storeSession } from "../adapters/portal-tokens.js";
import { filePortalEvent } from "./portal-event.js";

const DAY_MS = 86_400_000;

/** The code key, or 501 not_built naming the setting: without it no portal code is stored, sent or checked. */
function keyOf(ctx: UseCaseContext): Buffer {
  const key = portalCodeKey(ctx.env);
  if (key === null) throw new ApiFailure("not_built", "the supplier portal's sign-in needs the TRAMP_SECRET_KEY setting (at least 32 characters) to key its code hashes");
  return key;
}

export async function requestPortalCode(ctx: UseCaseContext, body: { email: string }): Promise<{ sent: true }> {
  const db = dbOf(ctx);
  const email = normalEmail(body.email);
  const key = keyOf(ctx);
  if (await knownToPortal(db.pool, email)) await sendPortalCode(db, ctx.ports, email, key);
  return { sent: true };
}

export interface PortalSession {
  token: string;
  expiresAt: string;
  audience: "portal";
  suppliers: Array<{ id: string; name: string }>;
}

export async function openPortalSession(ctx: UseCaseContext, body: { email: string; code: string }): Promise<PortalSession> {
  const db = dbOf(ctx);
  const email = normalEmail(body.email);
  return usePortalCode(db, ctx.ports.clock, { email, code: body.code }, keyOf(ctx), async (tx) => {
    const at = ctx.ports.clock.now();
    const now = new Date(at);
    const people = (await openPortalPeople(tx, email, at)).filter((p) => p.supplierIds.length > 0);
    const supplierIds = people.flatMap((p) => p.supplierIds);
    if (supplierIds.length === 0) throw wrongCode();
    const expires = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
    const token = await storeSession(tx, { email, portalPersonIds: people.map((p) => p.id), supplierIds, expiresAt: expires, now });
    await tx.query(`UPDATE supplier SET portal_state = 'active' WHERE id = ANY ($1::text[]) AND portal_state <> 'active'`, [supplierIds]);
    for (const p of people) {
      await filePortalEvent(tx, db, { organisationId: p.organisationId, portalPersonId: p.id, supplierId: null, action: "createSession", recordId: p.id, subjectType: "portal_person", at, detail: { suppliers: p.supplierIds.length } });
    }
    const names = await tx.query<{ id: string; name: string }>(`SELECT id, name FROM supplier WHERE id = ANY ($1::text[]) ORDER BY name, id`, [supplierIds]);
    return { token, expiresAt: brusselsDateTime(expires), audience: "portal", suppliers: names.rows };
  });
}
