import { registerScopeResolver, type Session } from "../../ports/index.js";
import type { CoreDatabase } from "../../core/index.js";

/**
 * {captureId}: a capture is in scope for its own person, and for a finance lead of its entity once it is matched
 * (mobile-app.md 5.1 "Read by"); every other id, of another person, company or organisation, answers not_found.
 * Reading is all a finance lead may do: each move checks the capture's own person (usecases/capture-moves.ts).
 * Registered once per process (the core refuses a second registration).
 */
let registered = false;
export function registerCaptureScope(): void {
  if (registered) return;
  registered = true;
  registerScopeResolver("captureId", async ({ id, session, db }: { id: string; session: Session; db: unknown }) => {
    const r = await (db as CoreDatabase).pool.query(
      `SELECT 1 FROM capture WHERE id = $1 AND organisation_id = $2
         AND (person_id = $3 OR ($4 AND outcome IN ('matched', 'pay_back_drafted') AND entity_id = ANY($5)))`,
      [id, session.organisationId, session.personId, session.access.role === "finance_lead", session.entityIds],
    );
    return (r.rowCount ?? 0) > 0;
  });
}
