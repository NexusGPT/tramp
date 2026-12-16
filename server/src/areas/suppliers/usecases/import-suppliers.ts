import { ApiFailure } from "../../../ports/http.js";
import { holdsIban } from "../adapters/account-store.js";
import { getSupplierRow, insertSupplier, updateSupplier } from "../adapters/supplier-store.js";
import { learnableDomain, newV2Id, parseOr400 } from "../domain/basics.js";
import { SUP_IMPORT_MAX_ROWS } from "../domain/constants.js";
import { csvRecords } from "../domain/csv.js";
import { isValidIban } from "../domain/iban.js";
import { ImportBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { mayEdit } from "./editor.js";
import { proposeAccount } from "./propose-account.js";

interface RowResult {
  line: number;
  supplierId: string | null;
  action: "create" | "update" | "skip";
  problem: string | null;
  changeId: string | null;
}

/**
 * POST /v1/suppliers/import (SUP-15): a CSV of at most SUP_IMPORT_MAX_ROWS rows (columns of supplierTemplate).
 * `create` adds suppliers; `update` changes the suppliers named by `id` in this organisation, and only those the
 * caller may edit (a finance lead any; anyone else only one they own, as editSupplier does). An id of another
 * organisation is a row problem, like a missing one. An IBAN in a row is NEVER written live: it becomes a pending
 * account behind one supplier change (HR-SUP-13). Every row is checked first; with any problem nothing is written.
 * `dryRun` answers what would happen and writes nothing.
 */
export async function importSuppliers(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(ImportBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  const records = csvRecords(Buffer.from(b.file.contentBase64, "base64").toString("utf8"));
  if (records.length > SUP_IMPORT_MAX_ROWS) throw new ApiFailure("invalid", `the file has ${records.length} rows; at most ${SUP_IMPORT_MAX_ROWS}`);
  const results: RowResult[] = [];
  for (const [i, r] of records.entries()) results.push(await check(d, b.mode, i + 2, r));
  const problems = results.filter((r) => r.problem !== null);
  if (b.dryRun) return { dryRun: true, written: false, rows: results };
  if (problems.length > 0) {
    throw new ApiFailure("invalid", `${problems.length} rows do not hold: nothing was imported`, { fields: problems.map((p) => ({ path: `/file/line/${p.line}`, problem: p.problem ?? "" })) });
  }
  await inTransaction(pool, async (tx) => {
    for (const [i, r] of records.entries()) {
      const res = results[i];
      if (res === undefined) continue;
      const id = res.supplierId ?? newV2Id("sup");
      const domain = r.email ? learnableDomain(r.email) : null;
      if (res.action === "create") await insertSupplier(tx, { id, organisationId, name: r.name ?? "", email: r.email || null, email_domains: domain ? [domain] : [], known_ibans: [] });
      else {
        const set: Record<string, unknown> = {};
        if (r.name) set.name = r.name;
        if (r.email) set.email = r.email;
        await updateSupplier(tx, organisationId, id, set);
      }
      res.supplierId = id;
      if (r.iban && !(await holdsIban(tx, organisationId, id, r.iban))) res.changeId = (await proposeAccount(tx, { organisationId, supplierId: id, iban: r.iban, holderName: r.holder_name || null, bic: null, source: "import", requestedBy: personId })).changeId;
    }
  });
  return { id: results[0]?.supplierId ?? null, dryRun: false, written: true, rows: results };
}

async function check(d: Deps, mode: "create" | "update", line: number, r: Record<string, string>): Promise<RowResult> {
  const out: RowResult = { line, supplierId: null, action: mode, problem: null, changeId: null };
  if (r.iban && !isValidIban(r.iban)) return { ...out, problem: "the IBAN's check digits are wrong" };
  if (r.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) return { ...out, problem: "the email is not an address" };
  if (mode === "create") return r.name ? out : { ...out, problem: "a new supplier needs a name" };
  if (!r.id) return { ...out, problem: "an update row needs the supplier id" };
  if ((await getSupplierRow(d.db.pool, d.session.organisationId, r.id)) === null) return { ...out, problem: "no such supplier in this organisation" };
  if (!(await mayEdit(d, r.id))) return { ...out, problem: "you may not edit this supplier: only its owners and a finance lead do" };
  return { ...out, supplierId: r.id };
}
