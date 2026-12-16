import { ApiFailure } from "../../../ports/http.js";
import { decideChange, insertChange } from "../adapters/change-store.js";
import { insertContact } from "../adapters/contact-store.js";
import { getSupplierRow, insertSupplier, settlePending } from "../adapters/supplier-store.js";
import { learnableDomain, newV2Id, parseOr400 } from "../domain/basics.js";
import { CreateSupplierBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { noteDuplicates } from "./note-duplicates.js";
import { portOrNull } from "./ports.js";
import { proposeAccount } from "./propose-account.js";
import { supplierView } from "./views.js";

/**
 * POST /v1/suppliers (SUP-13). Writes the supplier, its email as the default contact (rule L4's domain learning,
 * never a public mail domain, L6), each given account as a pending change (SUP-11), and an open duplicate for each
 * look-alike of the organisation (SUP-21). When the approvals part is registered, the new supplier follows the
 * "New supplier" policy: it is `pending` with a `create` change until approved (vendors.md section 6, last line).
 */
export async function createSupplier(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(CreateSupplierBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  const ext: Record<string, unknown> = {};
  if (b.kind !== undefined || b.nationalNumber) {
    ext.kind = b.kind ?? "company";
    ext.national_number = b.nationalNumber ?? null;
  }
  if (b.vatNumber) {
    const same = await pool.query<{ id: string }>(`SELECT id FROM supplier WHERE organisation_id = $1 AND vat_number = $2`, [organisationId, b.vatNumber]);
    if (same.rows[0]) throw new ApiFailure("conflict", `a supplier with this VAT number exists: ${same.rows[0].id}`);
    ext.vat_number = b.vatNumber;
  }
  if (b.paymentTermsDays !== undefined && b.paymentTermsDays !== null) {
    ext.payment_terms_days = b.paymentTermsDays;
  }
  if (b.entityIds && b.entityIds.length > 0) {
    ext.default_entity_id = b.entityIds[0];
  }
  const approvals = portOrNull("approvals");
  if (approvals !== null) ext.status = "pending";
  const id = newV2Id("sup");
  const domain = b.email ? learnableDomain(b.email) : null;
  const made = await inTransaction(pool, async (tx) => {
    await insertSupplier(tx, { id, organisationId, name: b.name, email: b.email ?? null, email_domains: domain ? [domain] : [], known_ibans: [], ...ext });
    if (b.email) {
      await insertContact(tx, { id: newV2Id("spc"), organisationId, supplierId: id, name: null, email: b.email, phone: null, isDefault: true, source: "person", learnedFromId: null, confirmed: true });
    }
    const accounts = [];
    for (const a of b.accounts ?? []) accounts.push(await proposeAccount(tx, { organisationId, supplierId: id, iban: a.iban, holderName: a.holderName ?? null, bic: a.bic ?? null, source: "person", requestedBy: personId }));
    let changeId: string | null = null;
    if (approvals !== null) {
      changeId = newV2Id("sch");
      await insertChange(tx, { id: changeId, organisationId, supplierId: id, kind: "create", fields: [{ field: "supplier", old: null, new: { name: b.name } }], source: "person", requestedBy: personId, state: "pending" });
    }
    const duplicates = await noteDuplicates(tx, { organisationId, id, name: b.name, domains: domain ? [domain] : [], ibans: accounts.map((a) => a.iban) });
    return { accounts, changeId, duplicates };
  });
  let flow: { flowId: string; state: string } | null = null;
  if (approvals !== null && made.changeId !== null) {
    flow = await approvals.submit({ session: d.session, subjectType: "supplier_change", subjectId: made.changeId, entityId: b.entityIds?.[0] ?? d.session.entityIds[0] ?? "", amount: null });
    const changeId = made.changeId;
    if (flow.state === "approved") {
      // the engine answered outside the creation's transaction: a hold placed meanwhile stays (settlePending)
      await inTransaction(pool, async (tx) => {
        await settlePending(tx, organisationId, id, "active");
        await decideChange(tx, organisationId, changeId, "approved");
      });
    }
  }
  const row = await getSupplierRow(pool, organisationId, id);
  if (row === null) throw new ApiFailure("internal", "the supplier just written cannot be read back");
  return { id, supplier: supplierView(row, d.session), change: made.changeId, approvalFlow: flow, accounts: made.accounts, duplicates: made.duplicates };
}
