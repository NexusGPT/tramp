/**
 * The event-log row of a portal write, written with the write's own transaction (bill-pay.md:425 "Every write adds an
 * `event_log` row"): the write and its row land together or not at all. A portal call has no person session, so the
 * core files no row for it (server/src/core/event-step.ts: "A write with no session files its own row"); the sign-in
 * files one too. The record written is the row's subject. The event log has no actor kind for a portal person yet
 * (actor_type is one of person, tramp, ai, scim, hr, developer_key): person_id stays null, the portal person is in the
 * detail. No token, code, link or secret is ever put in a detail.
 */
import type pg from "pg";
import { extendedValues, hasExtendedColumns } from "../../../core/event-extended.js";
import { newId } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";

export interface PortalEvent {
  organisationId: string;
  portalPersonId: string;
  supplierId: string | null;
  action: string;
  recordId: string;
  subjectType: string;
  entityId?: string | null;
  at: string;
  detail?: Record<string, string | number | boolean | null>;
}

export async function filePortalEvent(tx: pg.PoolClient, db: CoreDatabase, e: PortalEvent): Promise<void> {
  const detail = { ...e.detail, supplierId: e.supplierId, portalPersonId: e.portalPersonId };
  const ext = (await hasExtendedColumns(db)) ? extendedValues({ subjectType: e.subjectType, subjectId: e.recordId, entityId: e.entityId ?? null }) : { columns: [], values: [] };
  const columns = ["id", "organisation_id", "person_id", "action", "record_id", "at", "detail", ...ext.columns];
  await tx.query(`INSERT INTO event_log (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, [
    newId("event_log"),
    e.organisationId,
    null,
    e.action,
    e.recordId,
    e.at,
    JSON.stringify(detail),
    ...ext.values,
  ]);
}
