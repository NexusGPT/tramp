/**
 * shareProfile and revokeShare (bill-pay.md BILL-79, P3): a supplier makes a link to its own profile with an end date
 * and can revoke it; a revoked or ended link answers 404 (openProfileShare). The link's token is shown once, in this
 * answer; `profile_share` keeps its SHA-256, the parts shared (`what`) and the portal person who made it.
 */
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { brusselsDateTime } from "../../../ports/clock.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newPortalId } from "../adapters/ids.js";
import { newToken, tokenHash } from "../adapters/portal-tokens.js";
import type { SHARE_PARTS } from "../shapes.js";
import { actingFor, actingForNamedOrOnly, supplierIdsOf } from "./portal-access.js";
import type { PortalAccess } from "./portal-access.js";
import { filePortalEvent } from "./portal-event.js";

type SharePart = (typeof SHARE_PARTS)[number];

export async function shareProfile(
  ctx: UseCaseContext,
  access: PortalAccess,
  body: { supplierId?: string | undefined; what: SharePart[]; endsOn: string },
): Promise<{ id: string; url: string; endsOn: string; what: SharePart[] }> {
  const acting = actingForNamedOrOnly(access, body.supplierId);
  if (body.endsOn < ctx.ports.clock.today()) throw new ApiFailure("invalid", "the end date is in the past", { fields: [{ path: "/endsOn", problem: "before today" }] });
  const parts = [...new Set(body.what)].sort();
  const db = dbOf(ctx);
  const id = newPortalId("profile_share");
  const token = newToken();
  await withTransaction(db, async (tx) => {
    await tx.query(
      `INSERT INTO profile_share (id, organisation_id, supplier_id, what, ends_on, openings, created_by, token_sha256) VALUES ($1, $2, $3, $4::text[], $5::date, '[]'::jsonb, $6, $7)`,
      [id, acting.organisationId, acting.supplierId, parts, body.endsOn, acting.portalPersonId, tokenHash(token)],
    );
    await filePortalEvent(tx, db, { ...acting, action: "shareProfile", recordId: id, subjectType: "profile_share", at: ctx.ports.clock.now(), detail: { endsOn: body.endsOn } });
  });
  const base = ctx.env.TRAMP_PUBLIC_URL?.replace(/\/+$/, "") ?? "";
  return { id, url: `${base}/share/${token}`, endsOn: body.endsOn, what: parts };
}

export async function revokeShare(ctx: UseCaseContext, access: PortalAccess, shareId: string): Promise<{ id: string; revokedAt: string }> {
  const db = dbOf(ctx);
  const row = (await db.pool.query<{ supplier_id: string }>(`SELECT supplier_id FROM profile_share WHERE id = $1 AND supplier_id = ANY ($2::text[])`, [shareId, supplierIdsOf(access)])).rows[0];
  if (!row) throw notFound();
  const acting = actingFor(access, row.supplier_id);
  const now = ctx.ports.clock.now();
  const revokedAt = await withTransaction(db, async (tx) => {
    const updated = await tx.query<{ revoked_at: Date }>(`UPDATE profile_share SET revoked_at = COALESCE(revoked_at, $2) WHERE id = $1 RETURNING revoked_at`, [shareId, now]);
    await filePortalEvent(tx, db, { ...acting, action: "revokeShare", recordId: shareId, subjectType: "profile_share", at: now });
    return updated.rows[0]!.revoked_at;
  });
  return { id: shareId, revokedAt: brusselsDateTime(revokedAt) };
}
