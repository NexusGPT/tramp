/**
 * updatePortalSupplier (bill-pay.md BILL-74; section 9 "A supplier changes its own bank account through the portal"):
 * the portal never writes the supplier record. Every change (details, tax details, bank account) becomes ONE
 * `supplier_change` (kind `edit`, source `form`, state `pending`) waiting for a person's decision at its first step;
 * a new bank account also waits as a `supplier_bank_account` (state `pending`, source `form`). Pay keeps the old IBAN
 * until vendors' decideSupplierChange approves the change. `fields` has vendors.md:309's shape, a list of
 * {field, old, new}, with svc-suppliers' field names (name, email, vatNumber, enterpriseNumber, nationalNumber,
 * address, and bank_account whose new value names the pending account). The change, the account and the event row
 * are one transaction. A supplier this session does not speak for answers 404; a national number is accepted only
 * for a supplier whose kind is `person` (a company is known by its enterprise number), and the change row keeps the
 * previous national number masked to its last 2 characters: the change list never shows a person's whole number.
 */
import type { z } from "zod";
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newPortalId } from "../adapters/ids.js";
import { printedIban } from "../domain/iban.js";
import type { SupplierPatchBody } from "../shapes.js";
import { actingFor } from "./portal-access.js";
import type { PortalAccess } from "./portal-access.js";
import { filePortalEvent } from "./portal-event.js";

type Body = z.infer<typeof SupplierPatchBody>;
export interface ChangeField {
  field: string;
  old: unknown;
  new: unknown;
}
export interface PortalSupplierChange {
  supplierChange: { id: string; supplierId: string; state: "pending"; step: 1; fields: Array<{ field: string; new: unknown }> };
}

interface Current {
  kind: string;
  name: string;
  email: string | null;
  vat_number: string | null;
  enterprise_number: string | null;
  national_number: string | null;
  address: unknown;
}

const masked = (value: string | null): string | null => (value === null ? null : `***${value.slice(-2)}`);

/** The {field, old, new} list of the plain fields, in a fixed order; a value the body leaves out is no field. */
function plainFields(body: Body, now: Current): ChangeField[] {
  const out: ChangeField[] = [];
  const add = (field: string, old: unknown, value: unknown) => {
    if (value !== undefined) out.push({ field, old: old ?? null, new: value });
  };
  add("name", now.name, body.details?.name);
  add("email", now.email, body.details?.email);
  add("enterpriseNumber", now.enterprise_number, body.taxDetails?.enterpriseNumber);
  add("vatNumber", now.vat_number, body.taxDetails?.vatNumber);
  add("nationalNumber", masked(now.national_number), body.taxDetails?.nationalNumber);
  add("address", now.address, body.taxDetails?.address);
  return out;
}

export async function updatePortalSupplier(ctx: UseCaseContext, access: PortalAccess, supplierId: string, body: Body): Promise<PortalSupplierChange> {
  const acting = actingFor(access, supplierId);
  let iban: string | null = null;
  if (body.bankAccount !== undefined) {
    iban = printedIban(body.bankAccount.iban);
    if (iban === null) throw new ApiFailure("invalid", "this IBAN's check digits are wrong", { fields: [{ path: "/bankAccount/iban", problem: "not an IBAN" }] });
  }
  const db = dbOf(ctx);
  const id = newPortalId("supplier_change");
  const at = ctx.ports.clock.now();
  const fields = await withTransaction(db, async (tx) => {
    const now = (
      await tx.query<Current>(`SELECT kind, name, email, vat_number, enterprise_number, national_number, address FROM supplier WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [
        supplierId,
        acting.organisationId,
      ])
    ).rows[0];
    if (!now) throw notFound();
    if (body.taxDetails?.nationalNumber !== undefined && now.kind !== "person") {
      throw new ApiFailure("invalid", "a national number belongs to a person supplier only", { fields: [{ path: "/taxDetails/nationalNumber", problem: "company" }] });
    }
    const list = plainFields(body, now);
    if (body.bankAccount !== undefined && iban !== null) {
      const accountId = newPortalId("supplier_bank_account");
      const bic = body.bankAccount.bic?.trim() || null;
      await tx.query(
        `INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, holder_name, bic, state, source, holder_check) VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'form', 'not_checked')`,
        [accountId, acting.organisationId, supplierId, iban, body.bankAccount.holderName, bic],
      );
      list.push({ field: "bank_account", old: null, new: { accountId, iban, holderName: body.bankAccount.holderName, bic } });
    }
    await tx.query(`INSERT INTO supplier_change (id, organisation_id, supplier_id, kind, fields, source, requested_by, state) VALUES ($1, $2, $3, 'edit', $4::jsonb, 'form', NULL, 'pending')`, [
      id,
      acting.organisationId,
      supplierId,
      JSON.stringify(list),
    ]);
    await filePortalEvent(tx, db, { ...acting, action: "updatePortalSupplier", recordId: id, subjectType: "supplier_change", at, detail: { fields: list.map((f) => f.field).join(",") } });
    return list;
  });
  // the answer gives the new values only: an old value (a national number among them) stays with the payer
  return { supplierChange: { id, supplierId, state: "pending", step: 1, fields: fields.map((f) => ({ field: f.field, new: f.new })) } };
}
