import type { V2 } from "@tramp/contracts";

/** multi-entity.md constant, the same as MATCHING_RUN_DAYS (docs/CONSTANTS.md C47). */
export const CROSS_ENTITY_DUPLICATE_DAYS = 90;

export interface PaidMovement {
  id: string;
  entityId: string;
  entityName: string;
  date: string;
  direction: "out" | "in";
  amount: V2.Money;
  counterparty: string;
  counterpartyIban: string | null;
  reference: string | null;
}

export interface CrossEntityDuplicate {
  movementIds: [string, string];
  entityIds: [string, string];
  entityNames: [string, string];
  sharedFields: Array<"supplier" | "amount" | "reference" | "iban">;
}

const plain = (s: string | null): string => (s ?? "").replace(/[\s.\-]/g, "").toLowerCase();
const days = (a: string, b: string): number => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * ENT-30: one supplier invoice paid by two entities of the group. Two outgoing payments of two DIFFERENT entities,
 * the same amount in the same currency, within CROSS_ENTITY_DUPLICATE_DAYS, AND the same invoice number in their
 * reference (a reference holding a digit). Two centres paying one supplier the same amount is normal (each its own
 * bank fees, its own subscription: the demo seed's "Frais de tenue de compte"); only one invoice number paid twice is
 * a duplicate. One row per pair, earlier payment first, naming both entities. Inside one entity: version 1's job.
 */
export function crossEntityDuplicates(movements: readonly PaidMovement[]): CrossEntityDuplicate[] {
  const out = movements.filter((m) => m.direction === "out").slice().sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const rows: CrossEntityDuplicate[] = [];
  for (let i = 0; i < out.length; i += 1) {
    for (let j = i + 1; j < out.length; j += 1) {
      const a = out[i]!;
      const b = out[j]!;
      if (a.entityId === b.entityId || a.amount.currency !== b.amount.currency || a.amount.cents !== b.amount.cents) continue;
      if (days(a.date, b.date) > CROSS_ENTITY_DUPLICATE_DAYS) continue;
      const shared: CrossEntityDuplicate["sharedFields"] = ["amount"];
      if (plain(a.counterparty) !== "" && plain(a.counterparty) === plain(b.counterparty)) shared.push("supplier");
      if (!/[0-9]/.test(plain(a.reference)) || plain(a.reference) !== plain(b.reference)) continue;
      shared.push("reference");
      if (plain(a.counterpartyIban) !== "" && plain(a.counterpartyIban) === plain(b.counterpartyIban)) shared.push("iban");
      rows.push({ movementIds: [a.id, b.id], entityIds: [a.entityId, b.entityId], entityNames: [a.entityName, b.entityName], sharedFields: shared });
    }
  }
  return rows;
}
