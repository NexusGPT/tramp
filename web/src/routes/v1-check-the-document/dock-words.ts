import type { Schemas } from "../../api/index";

/** What the dock says after Match and close: the refusal, or the next payment to check. Pure (dock-words.test.ts). */

/** The words of a refused request, as the service wrote them (ApiError.error.message). The failure wording of
 *  EXT-1.3 is not decided yet (docs/JOURNEYS.md: `?` (Q1)), so the service's own words are shown as they come. */
export function errorWords(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const inner = error.error;
    if (typeof inner === "object" && inner !== null && "message" in inner && typeof inner.message === "string" && inner.message) {
      return inner.message;
    }
  }
  return "tramp did not answer. Try again in a moment.";
}

/** True when the service answered not_found: an address to a document that is not on this payment. */
export function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("error" in error)) return false;
  const inner = error.error;
  return typeof inner === "object" && inner !== null && "code" in inner && inner.code === "not_found";
}

/** "Next: Cabinet Alpha, 19 days late", from the match answer's next To do item. */
export function nextLine(next: Schemas["MatchMovementResponse"]["next"]): string | null {
  if (!next) return null;
  if (next.kind !== "document") return `Next: ${next.supplier.name}`;
  const when = next.state === "late" ? `${next.daysSincePayment} days late` : next.daysSincePayment === 1 ? "paid 1 day ago" : `paid ${next.daysSincePayment} days ago`;
  return `Next: ${next.supplier.name}, ${when}`;
}
