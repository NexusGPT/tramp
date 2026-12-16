import { IsoDate, ReadMoney } from "@tramp/contracts";
import { z } from "zod";
import type { CoreDatabase } from "../../core/index.js";
import type { Session } from "../../ports/index.js";
import type { TodoRow } from "../../ports/v2/index.js";
import { hasColumn } from "./columns.js";
import { CROSS_ENTITY_DUPLICATE_DAYS } from "./domain/cross-entity-duplicates.js";

/** The To do kind of this area (mobile-app.md 4.2 lists the kinds; this one is to be added there: card Tasks). */
export const ROUTED_DOCUMENT_KIND = "routed_document";

const Row = z.object({
  id: z.string(), entity_id: z.string(), entity_name: z.string(), from_entity_id: z.string().nullable(), from_entity_name: z.string().nullable(),
  read: z.unknown(), routed_at: z.string(),
});

/**
 * ENT-HR-09: an invoice read in one entity's mailbox that names another entity as its buyer is moved to that entity
 * by the entities.buyer_routing job. Until a payment pairs it (or a bill takes it), it waits on the new entity's
 * people: one To do row per document, for the sessions whose scope holds that entity, never the mailbox owner's.
 * Rows of the last CROSS_ENTITY_DUPLICATE_DAYS days.
 */
/** The read values a row shows, read loosely: a document read only partly still makes its row. */
const Read = z
  .object({ supplier: z.string().nullish(), invoiceNumber: z.string().nullish(), total: ReadMoney.nullish(), dueOn: IsoDate.nullish() })
  .passthrough();

/**
 * Rows in the shared shape of a To do provider (docs/CORE-SEAMS-V2.md "A To do provider's row"): kind, ownerArea,
 * subjectType, subjectId, title, amount (the read total in its own currency, or null), dueOn, late, forPersonId (the
 * person asking: one row per person it is for) and entityId (the company it now belongs to).
 */
export async function routedDocumentRows(db: CoreDatabase, session: Session, today: string): Promise<TodoRow[]> {
  // document.bill_id is 0004's: on an older database no document is a bill's yet
  const billFree = (await hasColumn(db.pool, "document", "bill_id")) ? "d.bill_id IS NULL" : "TRUE";
  const r = await db.pool.query(
    `SELECT d.id, d.entity_id, e.name AS entity_name, ev.detail->>'fromEntityId' AS from_entity_id, f.name AS from_entity_name, d.read,
            to_char(ev.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS routed_at
       FROM document d JOIN entity e ON e.id = d.entity_id
       JOIN LATERAL (SELECT x.at, x.detail FROM event_log x WHERE x.record_id = d.id AND x.action = 'job.entities.buyer_routing'
                      AND x.organisation_id = e.organisation_id ORDER BY x.at DESC LIMIT 1) ev ON true
       LEFT JOIN entity f ON f.id = ev.detail->>'fromEntityId' AND f.organisation_id = e.organisation_id
      WHERE e.organisation_id = $1 AND d.entity_id = ANY($2::text[]) AND d.created_at >= ($3::date - $4::int)
        AND ${billFree} AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.document_id = d.id AND p.state <> 'rejected')
      ORDER BY ev.at, d.id`,
    [session.organisationId, session.entityIds, today, CROSS_ENTITY_DUPLICATE_DAYS],
  );
  return r.rows.map((raw) => {
    const x = Row.parse(raw);
    const parsed = Read.safeParse(x.read ?? {});
    const v = parsed.success ? parsed.data : {};
    const what = [v.invoiceNumber ? `Invoice ${v.invoiceNumber}` : "An invoice", v.supplier ? `from ${v.supplier}` : null].filter(Boolean).join(" ");
    const dueOn = v.dueOn ?? null;
    return {
      kind: ROUTED_DOCUMENT_KIND,
      ownerArea: "entities",
      subjectType: "document",
      subjectId: x.id,
      title: `${what}, addressed to ${x.entity_name}${x.from_entity_name ? `, found in ${x.from_entity_name}'s mailbox` : ""}`,
      amount: v.total ? { cents: v.total.cents, currency: v.total.currency } : null,
      dueOn,
      late: dueOn !== null && dueOn < today,
      forPersonId: session.personId,
      entityId: x.entity_id,
    };
  });
}
