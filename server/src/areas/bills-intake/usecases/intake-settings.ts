import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { idOf } from "../input.js";
import type { Sql } from "../store.js";
import { inTransaction } from "../store.js";
import { partsOf } from "./kit.js";

/**
 * GET and PUT /v1/bill-intake (getBillIntake, updateBillIntake): the settings of `intake_setting` (bill-pay.md:403),
 * with the organisation's bills addresses (read only here: extension.md's requests manage them), its intake rules and
 * its supplier portal logins. A login shows its url and user name, NEVER its secret or the secret's reference.
 */
export const UpdateIntakeBody = z
  .object({
    // "known_senders" is the money tests' word for the spec's `known` (HR-BILL-15); both are taken.
    senderFilter: z.enum(["known", "known_senders", "people_only", "anyone"]).transform((v) => (v === "known_senders" ? "known" : v)),
    attachmentFilter: z.enum(["invoice_like", "all"]),
    recipientFilter: z.union([z.literal("any"), z.string().email()]),
    maskFiltered: z.boolean(),
    signature: z.enum(["mailbox", "tramp"]),
    portalInvoicesOn: z.boolean(),
    autoSubmitImports: z.boolean(),
    autoSubmit: z.enum(["off", "after_2", "after_1", "immediately"]),
    excludedSupplierIds: z.array(idOf("sup")).max(500),
  })
  .partial()
  .strict();

const COLUMNS = { senderFilter: "sender_filter", attachmentFilter: "attachment_filter", recipientFilter: "recipient_filter", maskFiltered: "mask_filtered", signature: "signature", portalInvoicesOn: "portal_invoices_on", autoSubmitImports: "auto_submit_imports", autoSubmit: "auto_submit", excludedSupplierIds: "excluded_supplier_ids" } as const;

export async function getBillIntake(ctx: UseCaseContext) {
  const { session, sql } = partsOf(ctx);
  return intakeView(sql, session.organisationId, session.entityIds);
}

export async function updateBillIntake(ctx: UseCaseContext, body: z.infer<typeof UpdateIntakeBody>) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, (sql) => writeIntake(sql, session.organisationId, session.entityIds, body));
}

/** One transaction: a field whose column is not built (excluded_supplier_ids) answers 501 and writes nothing. */
async function writeIntake(sql: Sql, org: string, entityIds: readonly string[], body: z.infer<typeof UpdateIntakeBody>) {
  if (body.excludedSupplierIds !== undefined && body.excludedSupplierIds.length > 0) {
    const found = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM supplier WHERE organisation_id = $1 AND id = ANY($2::text[])`, [org, body.excludedSupplierIds]);
    if (found[0]?.n !== new Set(body.excludedSupplierIds).size) throw notFound();
  }
  await ensureIntakeSetting(sql, org);
  for (const [key, column] of Object.entries(COLUMNS) as Array<[keyof typeof COLUMNS, string]>) {
    const value = body[key];
    if (value !== undefined) await sql(`UPDATE intake_setting SET ${column} = $2 WHERE organisation_id = $1`, [org, value]);
  }
  return intakeView(sql, org, entityIds);
}

/** The organisation's row with the spec's defaults (bill-pay.md:403), when it has none yet. */
export async function ensureIntakeSetting(sql: Sql, org: string): Promise<void> {
  await sql(
    `INSERT INTO intake_setting (organisation_id, sender_filter, attachment_filter, recipient_filter, mask_filtered, signature, portal_invoices_on, auto_submit_imports, auto_submit)
     VALUES ($1, 'known', 'invoice_like', 'any', false, 'tramp', true, false, 'off') ON CONFLICT (organisation_id) DO NOTHING`,
    [org],
  );
}

async function intakeView(sql: Sql, org: string, entityIds: readonly string[]) {
  const s = (await sql<Record<string, unknown>>(`SELECT * FROM intake_setting WHERE organisation_id = $1`, [org]))[0];
  const addresses = await sql(`SELECT id, entity_id AS "entityId", address, state FROM intake_address WHERE organisation_id = $1 AND purpose = 'bills' AND (entity_id IS NULL OR entity_id = ANY($2::text[])) ORDER BY address`, [org, entityIds]);
  const rules = await sql(`SELECT id, kind, scope, supplier_id AS "supplierId", condition, action, position FROM intake_rule WHERE organisation_id = $1 ORDER BY position, id`, [org]);
  const logins = await sql(`SELECT id, supplier_id AS "supplierId", portal_url AS url, username, last_used_at AS "lastUsedAt" FROM supplier_login WHERE organisation_id = $1 ORDER BY supplier_id`, [org]);
  return {
    id: org,
    settings: {
      senderFilter: s?.sender_filter ?? "known", attachmentFilter: s?.attachment_filter ?? "invoice_like", recipientFilter: s?.recipient_filter ?? "any",
      maskFiltered: s?.mask_filtered ?? false, signature: s?.signature ?? "tramp", portalInvoicesOn: s?.portal_invoices_on ?? true,
      autoSubmitImports: s?.auto_submit_imports ?? false, autoSubmit: s?.auto_submit ?? "off", excludedSupplierIds: s?.excluded_supplier_ids ?? [],
    },
    addresses, rules, logins,
  };
}
