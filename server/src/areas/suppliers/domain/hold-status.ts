/**
 * The status a release returns to (vendors.md:343, "status before the hold"), from what was recorded:
 * - `kept`: the status the hold's own row recorded (null when the hold left no row);
 * - `creation`: the state of the supplier's creation change (null when it was created without one).
 * A supplier `pending` before its hold follows its creation change since: approved → `active`, rejected or cancelled
 * → `inactive`, still waiting → `pending`. With no row, only a creation change can say it; with neither, the earlier
 * status is unknown and the answer is null (the release is refused, never guessed `active`).
 */
const KEPT = new Set(["active", "inactive", "unmanaged"]);

function fromCreation(creation: string | null): string | null {
  if (creation === "approved") return "active";
  if (creation === "rejected" || creation === "cancelled") return "inactive";
  return creation === "pending" ? "pending" : null;
}

export function statusAfterRelease(kept: string | null, creation: string | null): string | null {
  if (kept !== null && KEPT.has(kept)) return kept;
  if (kept === "pending") return fromCreation(creation) ?? "pending";
  return fromCreation(creation);
}
