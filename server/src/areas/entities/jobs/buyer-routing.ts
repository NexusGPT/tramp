import { z } from "zod";
import { appendEvent } from "../../../core/index.js";
import type { JobContext } from "../../../jobs/context.js";
import type { AreaRunTime } from "../../../ports/v2/index.js";
import { CROSS_ENTITY_DUPLICATE_DAYS } from "../domain/cross-entity-duplicates.js";
import { plainVatNumber } from "../domain/vat-number.js";
import { recordLinks, unlinkedCondition } from "../entities/movement-links.js";
import { daysBefore } from "../fx/rates.js";

const Doc = z.object({ id: z.string(), entity_id: z.string(), organisation_id: z.string(), buyer: z.string().nullable(), buyer_vat: z.string().nullable() });
const Ent = z.object({ id: z.string(), organisation_id: z.string(), raw: z.record(z.string(), z.unknown()) });

const words = (s: string): string => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

/** The names an entity answers to on an invoice: its name, legal and trade names (once stored), and its VAT number. */
function namesOf(raw: Record<string, unknown>): { names: string[]; vat: string | null } {
  const names = ["name", "legal_name", "trade_name"].map((k) => raw[k]).filter((v): v is string => typeof v === "string" && v.trim() !== "").map(words);
  return { names, vat: typeof raw.vat_number === "string" ? plainVatNumber(raw.vat_number) : null };
}

/**
 * entities.buyer_routing (ENT-HR-09): a document whose read buyer (name or VAT number) names exactly ONE other entity
 * of the same organisation moves to that entity, so it reaches that entity's people and never the mailbox owner's.
 * Only documents of the last CROSS_ENTITY_DUPLICATE_DAYS that nothing links yet (no pair, bill, check...) move; each
 * move writes one event-log row. Every query is scoped to the document's organisation.
 */
export async function runBuyerRouting(ctx: JobContext, time: AreaRunTime): Promise<{ moved: string[] }> {
  const pool = ctx.db.pool;
  const links = await recordLinks(pool, "document");
  const docs = (await pool.query(
    `SELECT d.id, d.entity_id, e.organisation_id, nullif(trim(d.read->>'buyer'), '') AS buyer,
            nullif(trim(coalesce(d.read->>'buyer_vat_number', d.read->>'buyerVatNumber')), '') AS buyer_vat
       FROM document d JOIN entity e ON e.id = d.entity_id
      WHERE d.created_at >= $1::date AND (d.read ? 'buyer' OR d.read ? 'buyer_vat_number' OR d.read ? 'buyerVatNumber') AND ${unlinkedCondition(links, "d")}
      ORDER BY d.created_at, d.id`,
    [daysBefore(time.today, CROSS_ENTITY_DUPLICATE_DAYS)],
  )).rows.map((r) => Doc.parse(r));
  const orgIds = [...new Set(docs.map((d) => d.organisation_id))];
  const entities = (await pool.query(`SELECT id, organisation_id, to_jsonb(e) AS raw FROM entity e WHERE organisation_id = ANY($1::text[])`, [orgIds])).rows.map((r) => Ent.parse(r));
  const moved: string[] = [];
  for (const d of docs) {
    const match = entities.filter((e) => {
      if (e.organisation_id !== d.organisation_id) return false;
      const n = namesOf(e.raw);
      return (d.buyer !== null && n.names.includes(words(d.buyer))) || (d.buyer_vat !== null && n.vat !== null && n.vat === plainVatNumber(d.buyer_vat));
    });
    const target = match.length === 1 ? match[0]! : null;
    if (target === null || target.id === d.entity_id) continue;
    const res = await pool.query(`UPDATE document SET entity_id = $2 WHERE id = $1 AND entity_id = $3 AND ${unlinkedCondition(links, "document")}`, [d.id, target.id, d.entity_id]);
    if (res.rowCount !== 1) continue;
    moved.push(d.id);
    await appendEvent(ctx.db, {
      organisationId: d.organisation_id, personId: null, action: "job.entities.buyer_routing", recordId: d.id, at: time.now,
      detail: { fromEntityId: d.entity_id, toEntityId: target.id, why: "the invoice names this entity as its buyer" },
    });
  }
  ctx.log("info", "entities.buyer_routing", { checked: docs.length, moved: moved.length });
  return { moved };
}
