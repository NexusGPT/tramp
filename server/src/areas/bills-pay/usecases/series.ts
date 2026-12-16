import { appendEvent, newId } from "../../../core/index.js";
import type { JobContext, RunTime } from "../../../jobs/context.js";
import { SERIES_CREATE_DAYS_BEFORE } from "../constants.js";
import { addDays, nextPaymentDate } from "../domain.js";

/**
 * bills-pay.series, daily (BILL-57, BILL-58; HR-BILL-12's mechanism). The series store and its requests are
 * svc-bills-intake's (`bill_series`, bill-pay.md:409; its series code names this job as svc-bills-pay's). For each
 * active series whose next payment date is at most SERIES_CREATE_DAYS_BEFORE days away, ONE bill per run of the series:
 * - numbered as the template, then "-2", "-3" from the second bill (BILL-57);
 * - the FIRST bill takes the normal approvals: the job never approves it (nobody approves a bill they added,
 *   bill-pay.md:527; the lead's ruling, docs/CORE-SEAMS-V2.md "A bill series");
 * - a later bill is approved alone by the series rule only when "approve each" is off, no change asked a fresh approval
 *   (the template's approveNextBill, set by updateSeries on a new IBAN), the first bill is APPROVED (to_pay or paid with a
 *   live approval) and the later bill's supplier, total and IBAN equal that first bill's (BILL-58); else at step 1. That
 *   approval is recorded as the series rule's: one approval row naming the series' author, its reason saying so;
 * - the series then moves to its next payment date, and ends after its count or date.
 * The series row is locked (SKIP LOCKED: two job runs never make the same bill twice).
 */
interface Template {
  entityId: string;
  supplierId: string;
  total: { cents: number; currency: string };
  iban: string;
  description?: string;
  number?: string;
  endsDetail?: "never" | { after: number } | { on: string };
  day?: number;
  approveNextBill?: boolean;
  made?: number;
}
interface SeriesRow {
  id: string;
  organisation_id: string;
  template: Template;
  frequency: string;
  approve_each: boolean;
  next_payment_date: string;
  created_by: string | null;
}

const compact = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();
interface FirstBill {
  supplier_id: string;
  total_cents: string;
  total_currency: string;
  iban: string;
  approved: boolean;
}
const equalsFirst = (f: FirstBill, t: Template) =>
  f.supplier_id === t.supplierId && Number(f.total_cents) === t.total.cents && f.total_currency === t.total.currency && compact(f.iban) === compact(t.iban);

export async function makeSeriesBills(ctx: JobContext, time: RunTime): Promise<{ made: string[]; skipped: string[] }> {
  const made: string[] = [];
  const skipped: string[] = [];
  const horizon = addDays(time.today, SERIES_CREATE_DAYS_BEFORE);
  const due = await ctx.db.pool.query<{ id: string }>("SELECT id FROM bill_series WHERE active AND next_payment_date IS NOT NULL AND next_payment_date <= $1::date ORDER BY id", [horizon]);
  for (const { id } of due.rows) {
    // one series at a time; a series late by several periods catches up one bill per pass, at most 24 in one run
    for (let pass = 0; pass < 24; pass += 1) {
      const out = await makeOne(ctx, id, horizon, time.now);
      if (out.kind === "made") made.push(out.billId);
      if (out.kind === "skipped") skipped.push(`${id}: ${out.why}`);
      if (out.kind !== "made") break;
    }
  }
  return { made, skipped };
}

async function makeOne(ctx: JobContext, seriesId: string, horizon: string, now: string): Promise<{ kind: "made"; billId: string } | { kind: "none" } | { kind: "skipped"; why: string }> {
  const client = await ctx.db.pool.connect();
  try {
    await client.query("BEGIN");
    try {
      const found = await client.query<SeriesRow>(
        `SELECT id, organisation_id, template, frequency, approve_each, next_payment_date::text AS next_payment_date, created_by
         FROM bill_series WHERE id = $1 AND active AND next_payment_date IS NOT NULL AND next_payment_date <= $2::date FOR UPDATE SKIP LOCKED`,
        [seriesId, horizon],
      );
      const s = found.rows[0];
      if (s === undefined) {
        await client.query("ROLLBACK");
        return { kind: "none" };
      }
      const t = s.template;
      const index = (t.made ?? 0) + 1;
      const ends = t.endsDetail ?? "never";
      if ((typeof ends === "object" && "after" in ends && index > ends.after) || (typeof ends === "object" && "on" in ends && s.next_payment_date > ends.on)) {
        await client.query("UPDATE bill_series SET active = false WHERE id = $1", [s.id]);
        await client.query("COMMIT");
        return { kind: "none" };
      }
      const owned = await client.query(
        "SELECT 1 FROM entity e, supplier p WHERE e.id = $1 AND e.organisation_id = $3 AND p.id = $2 AND p.organisation_id = $3",
        [t.entityId, t.supplierId, s.organisation_id],
      );
      if (owned.rowCount !== 1) {
        await client.query("ROLLBACK");
        return { kind: "skipped", why: "its entity or supplier is not of its organisation" };
      }
      // the first bill, approved by people: stage to_pay or paid with a live approval and no live rejection
      const first =
        index === 1
          ? null
          : (
              await client.query<FirstBill>(
                `SELECT b.supplier_id, b.total_cents::text AS total_cents, b.total_currency, b.iban,
                        (b.stage IN ('to_pay', 'paid') AND EXISTS (SELECT 1 FROM approval a WHERE a.bill_id = b.id AND a.reset = false AND a.verdict = 'approved')
                         AND NOT EXISTS (SELECT 1 FROM approval a WHERE a.bill_id = b.id AND a.reset = false AND a.verdict = 'rejected')) AS approved
                   FROM bill b WHERE b.series_id = $1 AND b.series_index = 1`,
                [s.id],
              )
            ).rows[0] ?? null;
      const alone = first !== null && first.approved && !s.approve_each && t.approveNextBill !== true && equalsFirst(first, t) && s.created_by !== null;
      const base = t.number ?? s.id;
      const billId = newId("bill");
      await client.query(
        `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, due_on, iban, file_key, source, stage, created_by, created_at,
           origin, series_id, series_index, description, auto_submitted)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, 'declaration', $10, $11, $12, 'recurring', $13, $14, $15, true)`,
        [
          billId, t.entityId, t.supplierId, index === 1 ? base : `${base}-${index}`, t.total.cents, t.total.currency, s.next_payment_date, t.iban,
          `${t.entityId}/series/${s.id}/${index}`, alone ? "to_pay" : "to_approve", s.created_by, now, s.id, index, t.description ?? null,
        ],
      );
      if (alone) {
        await client.query(
          `INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, reason, at, source)
           VALUES ($1, $2, $3, $4, 1, 'approved', 'approved by the series rule: approve each is off and supplier, total and IBAN equal the approved first bill', $5, 'person')`,
          [newId("approval"), t.entityId, billId, s.created_by, now],
        );
      }
      const template: Template = { ...t, made: index, approveNextBill: false };
      await client.query("UPDATE bill_series SET template = $2::jsonb, next_payment_date = $3::date WHERE id = $1", [
        s.id, JSON.stringify(template), nextPaymentDate(s.next_payment_date, s.frequency, t.day ?? Number(s.next_payment_date.slice(8, 10))),
      ]);
      await client.query("COMMIT");
      await appendEvent(ctx.db, { organisationId: s.organisation_id, personId: null, action: "makeSeriesBill", recordId: billId, at: now });
      return { kind: "made", billId };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    }
  } finally {
    client.release();
  }
}
