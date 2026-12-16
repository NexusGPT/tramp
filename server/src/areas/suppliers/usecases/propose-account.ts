import type pg from "pg";
import { ApiFailure } from "../../../ports/http.js";
import { accountsOf, insertAccount } from "../adapters/account-store.js";
import { insertChange } from "../adapters/change-store.js";
import { newV2Id } from "../domain/basics.js";
import { formatIban, isValidIban, sameIban } from "../domain/iban.js";

/**
 * A new bank account for a supplier, from a person, a form, an import or a bill (SUP-11, rule L2): checked, written
 * `pending`, and proposed by ONE `supplier_change` that someone other than its requester approves (SUP-30). It is
 * never live before that approval, and never `known` before a payment to it is seen (L1).
 * - a wrong check digit answers `invalid` (SUP-11);
 * - an IBAN the supplier already holds (not archived) answers `conflict` with that account's id.
 */
export async function proposeAccount(
  db: pg.PoolClient,
  a: { organisationId: string; supplierId: string; iban: string; holderName: string | null; bic: string | null; source: "person" | "form" | "import" | "bill"; requestedBy: string | null },
): Promise<{ accountId: string; changeId: string; iban: string }> {
  if (!isValidIban(a.iban)) {
    throw new ApiFailure("invalid", "the IBAN's check digits are wrong", { fields: [{ path: "/iban", problem: "the IBAN checksum does not hold (ISO 13616)" }] });
  }
  const iban = formatIban(a.iban);
  const held = (await accountsOf(db, a.organisationId, a.supplierId)).find((x) => x.state !== "archived" && sameIban(x.iban, iban));
  if (held) throw new ApiFailure("conflict", `the supplier already has this IBAN (${held.id}, ${held.state})`);
  const accountId = newV2Id("sba");
  const changeId = newV2Id("sch");
  await insertAccount(db, { id: accountId, organisationId: a.organisationId, supplierId: a.supplierId, iban, holderName: a.holderName, bic: a.bic, state: "pending", source: a.source });
  await insertChange(db, {
    id: changeId,
    organisationId: a.organisationId,
    supplierId: a.supplierId,
    kind: "edit",
    fields: [{ field: "bank_account", old: null, new: { accountId, iban, holderName: a.holderName } }],
    source: a.source,
    requestedBy: a.requestedBy,
    state: "pending",
  });
  return { accountId, changeId, iban };
}
