import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStore } from "../db.js";
import { parseInput } from "../inputs.js";
import { callOf } from "./context.js";

/**
 * Software licences (REP-30): the organisation's apps and the mapping of one app to its supplier. Building the list
 * from recurring software suppliers and counting users from an identity connector are not built this round
 * (handoff): the list shows what the store holds.
 */
export interface SoftwareApp {
  id: string;
  supplierId: string;
  name: string;
  domain: string;
  source: string;
  assignedUsers: number | null;
  activeUsers: number | null;
  /** REP-30's check: an app with users counted and 0 active shows "no active user". */
  note: string | null;
}

const appOf = (r: Record<string, unknown>): SoftwareApp => {
  const active = r.active_users === null ? null : Number(r.active_users);
  return {
    id: String(r.id), supplierId: String(r.supplier_id), name: String(r.name), domain: String(r.domain), source: String(r.source),
    assignedUsers: r.assigned_users === null ? null : Number(r.assigned_users), activeUsers: active, note: active === 0 ? "no active user" : null,
  };
};

export async function listSoftwareApps(ctx: UseCaseContext): Promise<{ apps: SoftwareApp[] }> {
  const c = callOf(ctx);
  await requireStore(c.pool, "software_app");
  const rows = await c.sql<Record<string, unknown>>(`SELECT id, supplier_id, name, domain, source, assigned_users, active_users FROM software_app WHERE organisation_id = $1 ORDER BY name, id`, [c.session.organisationId]);
  return { apps: rows.map(appOf) };
}

/** PATCH /v1/software-apps/{appId}: maps the app to one supplier of the organisation (a supplier elsewhere is not_found). */
export async function mapSoftwareApp(ctx: UseCaseContext, appId: string, body: unknown): Promise<SoftwareApp> {
  const c = callOf(ctx);
  const b = parseInput(z.object({ supplierId: z.string().regex(/^sup_[0-9a-z]{6,40}$/) }).strict(), body, "body");
  await requireStore(c.pool, "software_app");
  const supplier = await c.sql<{ id: string }>(`SELECT id FROM supplier WHERE id = $1 AND organisation_id = $2`, [b.supplierId, c.session.organisationId]);
  if (supplier.length === 0) throw notFound();
  const rows = await c.sql<Record<string, unknown>>(
    `UPDATE software_app SET supplier_id = $3 WHERE id = $1 AND organisation_id = $2 RETURNING id, supplier_id, name, domain, source, assigned_users, active_users`,
    [appId, c.session.organisationId, b.supplierId],
  );
  if (rows[0] === undefined) throw notFound();
  return appOf(rows[0]);
}
