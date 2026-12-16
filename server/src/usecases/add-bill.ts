import type { BillsApi, ReadValues } from "@tramp/contracts";
import type { z } from "zod";
import { documentFileKey } from "../adapters/files/index.js";
import { dbOf, newId, requireEntityInScope, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { billDetail } from "./get-bill.js";
import { sqlOf, type Sql } from "./list-bills.js";

/** docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES: 10 MB per photo or file. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The read values a bill row cannot exist without (the bill table's NOT NULL columns). */
const NEEDED = ["supplier", "invoiceNumber", "total", "dueOn", "iban"] as const satisfies ReadonlyArray<keyof ReadValues>;

/**
 * POST /v1/bills: Add a bill by photo or file; tramp reads it.
 * The file is stored first (a failed insert then leaves an unreferenced file, never a bill without its file),
 * then ONE transaction finds the organisation's supplier by name (a new name creates the supplier, with no known
 * account: its first bill carries new_bank_account) and inserts the bill at stage to_check, added by this person.
 * A read missing a value the bill needs answers `invalid`, naming each value: nothing is stored.
 */
export async function addBill(ctx: UseCaseContext, input: RouteInput<undefined, undefined, z.infer<typeof BillsApi.AddBillBody>>): Promise<z.infer<typeof BillsApi.BillDetail>> {
  const session = sessionOf(ctx);
  const { entityId, source, file } = input.body;
  requireEntityInScope(session, entityId);
  const text = file.contentBase64.replace(/\s+/g, "");
  if (!BASE64.test(text)) throw new ApiFailure("invalid", "the file is not base64", { fields: [{ path: "/file/contentBase64", problem: "not base64" }] });
  const bytes = new Uint8Array(Buffer.from(text, "base64"));
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
    throw new ApiFailure("invalid", `the file holds ${bytes.length} bytes; a bill file holds 1 to ${MAX_UPLOAD_BYTES}`, { fields: [{ path: "/file/contentBase64", problem: "size" }] });
  }
  const read = await ctx.ports.reader.read({ kind: "bill", bytes, contentType: file.contentType, fileName: file.fileName });
  const missing = NEEDED.filter((k) => read[k] === null);
  if (missing.length > 0) {
    throw new ApiFailure("invalid", `tramp could not read the ${missing.join(", ")} of this bill`, { fields: missing.map((k) => ({ path: `/file#${k}`, problem: "unread" })) });
  }
  const billId = newId("bill");
  const fileKey = documentFileKey(entityId, billId, file.fileName);
  await ctx.ports.files.put({ key: fileKey, bytes, contentType: file.contentType });
  const db = dbOf(ctx);
  await withTransaction(db, async (client) => {
    const sql = sqlOf(client);
    const supplierId = await supplierFor(sql, session.organisationId, read.supplier ?? "");
    await sql(
      `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, vat_cents, vat_currency, issued_on, due_on, iban, reference, file_key, source, stage, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $16, $6, $7, $8::date, $9::date, $10, $11, $12, $13, 'to_check', $14, $15::timestamptz)`,
      // each amount keeps the currency it was read in (multi-entity.md 5.6): a $1,200.00 read is a $1,200.00 bill
      [billId, entityId, supplierId, read.invoiceNumber, read.total?.cents, read.vat?.cents ?? null, read.vat?.currency ?? null, read.date, read.dueOn, read.iban, read.reference, fileKey, source, session.personId, ctx.ports.clock.now(), read.total?.currency],
    );
  });
  return billDetail(ctx, sqlOf(db.pool), billId);
}

/**
 * The organisation's supplier of that name (spaces and case ignored), or a new one with no known account.
 * Exported for the intake parts (svc-intake CS-6): call it inside the caller's transaction (`sqlOf(client)`).
 */
export async function supplierFor(sql: Sql, organisationId: string, name: string): Promise<string> {
  const clean = name.trim().replace(/\s+/g, " ");
  const found = await sql<{ id: string }>(
    `SELECT id FROM supplier WHERE organisation_id = $1 AND lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')) = lower($2) ORDER BY id LIMIT 1`,
    [organisationId, clean],
  );
  const existing = found[0];
  if (existing !== undefined) return existing.id;
  const id = newId("supplier");
  await sql(`INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans) VALUES ($1, $2, $3, NULL, '{}', '{}')`, [id, organisationId, clean]);
  return id;
}
