import { createHash } from "node:crypto";
import { z } from "zod";
import { cents, isoDate } from "../../../adapters/einvoice/xml.js";
import { documentFileKey } from "../../../adapters/files/keys.js";
import { newId } from "../../../core/ids.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { BILL_IMPORT_MAX_ROWS } from "../constants.js";
import { ibanValid } from "../domain/checks.js";
import { autoSubmit } from "../intake/auto-submit.js";
import { scanBillRow } from "../intake/scan.js";
import { inTransaction, newV2Id } from "../store.js";
import { parseCsv } from "./csv.js";
import { FileField, markUsed, takeFile } from "./file-input.js";
import { partsOf } from "./kit.js";

/**
 * POST /v1/bills/imports (importBills, BILL-10 family): a spreadsheet (CSV) of at most BILL_IMPORT_MAX_ROWS bills
 * becomes drafts at `to_check`, origin `spreadsheet`, in one entity. The mapping (column → field) is kept per header
 * set in `column_map`. Every row is checked first: one wrong row answers `invalid` naming row and column, and no draft
 * is made. Credits (`kind: credits`) are svc-bills-pay's `supplier_credit`: 501 naming it until that part lands.
 */
const FIELDS = ["supplier", "number", "total", "issuedOn", "dueOn", "iban", "reference", "description"] as const;
type Field = (typeof FIELDS)[number];
export const ImportBody = z.object({ entityId: z.string(), file: FileField, kind: z.enum(["bills", "credits"]), mapping: z.record(z.string(), z.enum(FIELDS)).optional() }).strict();

export async function importBills(ctx: UseCaseContext, body: z.infer<typeof ImportBody>) {
  if (body.kind === "credits") throw new ApiFailure("not_built", "a credit import makes supplier_credit rows of svc-bills-pay, not merged yet");
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const file = await takeFile(sql, ctx.ports, session.organisationId, body.file);
    const [header, ...rows] = parseCsv(Buffer.from(file.bytes).toString("utf8"));
    if (header === undefined || rows.length === 0) throw new ApiFailure("invalid", "the file holds no rows", { fields: [{ path: "/body/file", problem: "empty" }] });
    if (rows.length > BILL_IMPORT_MAX_ROWS) throw new ApiFailure("invalid", `${rows.length} rows: an import holds at most ${BILL_IMPORT_MAX_ROWS} bills`, { fields: [{ path: "/body/file", problem: "rows" }] });
    const headersHash = createHash("sha256").update(header.map((h) => h.trim().toLowerCase()).join("\u0000")).digest("hex");
    const saved = (await sql<{ mapping: Record<string, Field> }>(`SELECT mapping FROM column_map WHERE organisation_id = $1 AND kind = 'bills' AND headers_hash = $2`, [session.organisationId, headersHash]))[0];
    const mapping = body.mapping ?? saved?.mapping ?? Object.fromEntries(header.filter((h) => (FIELDS as readonly string[]).includes(h.trim())).map((h) => [h, h.trim() as Field]));
    const col = (f: Field) => header.findIndex((h) => mapping[h] === f);
    if (col("supplier") < 0 || col("total") < 0) throw new ApiFailure("invalid", "the mapping needs a supplier column and a total column", { fields: [{ path: "/body/mapping", problem: "supplier and total" }] });
    const problems: Array<{ path: string; problem: string }> = [];
    const parsed = rows.map((r, i) => {
      const get = (f: Field) => (col(f) < 0 ? "" : (r[col(f)] ?? "").trim());
      const total = cents(get("total").replace(",", "."));
      const issued = get("issuedOn") === "" ? null : isoDate(get("issuedOn"));
      const due = get("dueOn") === "" ? null : isoDate(get("dueOn"));
      const iban = get("iban") === "" ? null : get("iban");
      const at = (f: Field, why: string) => problems.push({ path: `/file/row/${i + 2}/${f}`, problem: why });
      if (get("supplier") === "") at("supplier", "required");
      if (total === null) at("total", "an amount like 412.00");
      if (get("issuedOn") !== "" && issued === null) at("issuedOn", "a date YYYY-MM-DD");
      if (get("dueOn") !== "" && due === null) at("dueOn", "a date YYYY-MM-DD");
      if (iban !== null && !ibanValid(iban)) at("iban", "the IBAN checksum is wrong");
      return { supplier: get("supplier"), number: get("number") || null, total, issued, due, iban, reference: get("reference") || null, description: get("description") || null };
    });
    if (problems.length > 0) throw new ApiFailure("invalid", `${problems.length} problems in the file: no bill was made`, { fields: problems });
    if (saved === undefined) await sql(`INSERT INTO column_map (id, organisation_id, kind, headers_hash, mapping) VALUES ($1, $2, 'bills', $3, $4::jsonb)`, [newV2Id("smp"), session.organisationId, headersHash, JSON.stringify(mapping)]);
    const now = ctx.ports.clock.now();
    const key = documentFileKey(body.entityId, newId("document"), file.fileName);
    await ctx.ports.files.put({ key, bytes: file.bytes, contentType: file.contentType });
    const billIds: string[] = [];
    for (const p of parsed) {
      const supplier = (await sql<{ id: string }>(`SELECT id FROM supplier WHERE organisation_id = $1 AND lower(btrim(name)) = lower($2) ORDER BY id LIMIT 1`, [session.organisationId, p.supplier]))[0];
      const id = newId("bill");
      await sql(
        `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, issued_on, due_on, iban, reference, description, file_key, source, origin, stage, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, 'EUR', $6::date, $7::date, $8, $9, $10, $11, 'upload', 'spreadsheet', 'to_check', $12, $13::timestamptz)`,
        [id, body.entityId, supplier?.id ?? null, p.number, p.total, p.issued, p.due, p.iban, p.reference, p.description, key, session.personId, now],
      );
      await scanBillRow(sql, session.organisationId, id);
      if (supplier !== undefined) await autoSubmit(sql, { organisationId: session.organisationId, billId: id, supplierId: supplier.id, now }, "import", []);
      billIds.push(id);
    }
    await markUsed(sql, file.uploadId, "bill_import", billIds[0] as string);
    return { id: billIds[0], billIds, rows: rows.length, mappingSaved: saved === undefined };
  });
}
