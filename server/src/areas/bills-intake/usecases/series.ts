import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { IsoDate, MoneyIn, Words, idOf } from "../input.js";
import type { Sql } from "../store.js";
import { newV2Id } from "../store.js";
import { partsOf } from "./kit.js";

/**
 * GET, POST, PATCH, DELETE /v1/bill-series (listSeries, createSeries, updateSeries, endSeries): `bill_series`
 * (bill-pay.md:409). The series job (svc-bills-pay) makes each bill SERIES_CREATE_DAYS_BEFORE its payment date.
 * A change of the template's IBAN sets `approveNextBill` in the template: the next bill of the series waits at step 1
 * even when approve_each is off (HR-BILL-12: "series bill 2 with a new IBAN goes to step 1").
 */
const Template = z.object({ entityId: z.string(), supplierId: idOf("sup"), total: MoneyIn, iban: z.string().min(15).max(42), description: Words(500).optional(), number: z.string().max(100).optional(), lines: z.array(z.record(z.string(), z.unknown())).max(150).optional() }).strict();
const Ends = z.union([z.literal("never"), z.object({ after: z.number().int().min(1).max(600) }).strict(), z.object({ on: IsoDate }).strict()]);
const Frequency = z.enum(["weekly", "monthly", "monthly_on_day", "quarterly", "yearly"]).transform((f) => (f === "monthly" ? "monthly_on_day" : f));
export const CreateSeriesBody = z.object({ template: Template, frequency: Frequency, ends: Ends, approveEach: z.boolean().default(false), firstPaymentDate: IsoDate }).strict();
export const UpdateSeriesBody = z.object({ template: Template, frequency: Frequency, ends: Ends, approveEach: z.boolean(), nextPaymentDate: IsoDate }).partial().strict();

interface Row {
  id: string;
  template: Record<string, unknown>;
  frequency: string;
  ends: string;
  approve_each: boolean;
  next_payment_date: string | null;
  created_by: string | null;
  active: boolean | string | null;
}
const COLS = `id, template, frequency, ends, approve_each, next_payment_date::text AS next_payment_date, created_by, active`;
const endsKind = (e: z.infer<typeof Ends>) => (e === "never" ? "never" : "after" in e ? "after_count" : "on_date");
const view = (r: Row) => ({ id: r.id, template: r.template, frequency: r.frequency, ends: r.ends, approveEach: r.approve_each, nextPaymentDate: r.next_payment_date, createdBy: r.created_by, active: r.active === true || r.active === "true" });

export async function listSeries(ctx: UseCaseContext) {
  const { session, sql } = partsOf(ctx);
  const rows = await sql<Row>(`SELECT ${COLS} FROM bill_series WHERE organisation_id = $1 AND template->>'entityId' = ANY($2::text[]) ORDER BY id`, [session.organisationId, session.entityIds]);
  return { series: rows.map(view) };
}

export async function createSeries(ctx: UseCaseContext, body: z.infer<typeof CreateSeriesBody>) {
  const { session, sql } = partsOf(ctx);
  const template = { ...body.template, endsDetail: body.ends, day: Number(body.firstPaymentDate.slice(8, 10)), approveNextBill: false, made: 0 };
  const rows = await sql<Row>(
    `INSERT INTO bill_series (id, organisation_id, template, frequency, ends, approve_each, next_payment_date, created_by, active) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7::date, $8, true) RETURNING ${COLS}`,
    [newV2Id("rbs"), session.organisationId, JSON.stringify(template), body.frequency, endsKind(body.ends), body.approveEach, body.firstPaymentDate, session.personId],
  );
  return view(rows[0] as Row);
}

async function seriesInScope(sql: Sql, ctx: UseCaseContext, seriesId: string): Promise<Row> {
  const { session } = partsOf(ctx);
  const row = (await sql<Row>(`SELECT ${COLS} FROM bill_series WHERE id = $1 AND organisation_id = $2 AND template->>'entityId' = ANY($3::text[])`, [seriesId, session.organisationId, session.entityIds]))[0];
  if (row === undefined) throw notFound();
  return row;
}

export async function updateSeries(ctx: UseCaseContext, seriesId: string, body: z.infer<typeof UpdateSeriesBody>) {
  const { sql } = partsOf(ctx);
  const row = await seriesInScope(sql, ctx, seriesId);
  if (row.active === false || row.active === "false") throw new ApiFailure("conflict", "this series has ended");
  const compact = (v: unknown) => String(v ?? "").replace(/\s+/g, "").toUpperCase();
  const ibanChanged = body.template !== undefined && compact(body.template.iban) !== compact(row.template.iban);
  const template = { ...row.template, ...(body.template ?? {}), ...(body.ends === undefined ? {} : { endsDetail: body.ends }), approveNextBill: row.template.approveNextBill === true || ibanChanged };
  const rows = await sql<Row>(
    `UPDATE bill_series SET template = $2::jsonb, frequency = coalesce($3, frequency), ends = coalesce($4, ends), approve_each = coalesce($5, approve_each), next_payment_date = coalesce($6::date, next_payment_date) WHERE id = $1 RETURNING ${COLS}`,
    [seriesId, JSON.stringify(template), body.frequency ?? null, body.ends === undefined ? null : endsKind(body.ends), body.approveEach ?? null, body.nextPaymentDate ?? null],
  );
  return view(rows[0] as Row);
}

export async function endSeries(ctx: UseCaseContext, seriesId: string) {
  const { sql } = partsOf(ctx);
  await seriesInScope(sql, ctx, seriesId);
  const rows = await sql<Row>(`UPDATE bill_series SET active = false WHERE id = $1 RETURNING ${COLS}`, [seriesId]);
  return view(rows[0] as Row);
}
