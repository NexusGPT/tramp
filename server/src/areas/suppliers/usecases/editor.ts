import type { Deps } from "./deps.js";
import { owns, requireOwner } from "./owners.js";

/**
 * The record half of `edit_own_supplier` (SUP-54): a finance lead edits any supplier; anyone else only one they own
 * (owners.ts answers not_found otherwise).
 */
export async function requireEditor(d: Deps, supplierId: string): Promise<void> {
  if (d.session.access.role === "finance_lead") return;
  await requireOwner(d, supplierId);
}

/** The same rule as a yes or no, for a check over many suppliers (an import's update rows). */
export async function mayEdit(d: Deps, supplierId: string): Promise<boolean> {
  return d.session.access.role === "finance_lead" || (await owns(d, supplierId));
}
