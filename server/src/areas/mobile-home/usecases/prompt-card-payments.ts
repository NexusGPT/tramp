import type { AreaPorts } from "../../../ports/index.js";
import type { CardPrompt } from "../adapters/card-prompts-pg.js";

/** CARD_PROMPT_MAX_PER_MOVEMENT (mobile-app.md section 7): one push per new card movement. */
export const CARD_PROMPT_MAX_PER_MOVEMENT = 1;
/** How far back a card payment still gets its prompt: CAPTURE_LOOKING_DAYS. */
export const CARD_PROMPT_DAYS = 30;

/**
 * APP-11: after each bank read, one notice per new card movement to its spender only, saying what it needs; the
 * tap opens the camera on that expense. The notice port of notifications.md dedupes on the movement
 * (`card_prompt:<movement>`), so a second run sends nothing new. A failure of one send is counted and logged,
 * and the others still go.
 */
export async function promptCardPayments(due: readonly CardPrompt[], notices: AreaPorts["notices"], log: (msg: string, facts: Record<string, unknown>) => void): Promise<{ sent: number; already: number; failed: number }> {
  const out = { sent: 0, already: 0, failed: 0 };
  for (const p of due) {
    try {
      const { created } = await notices.send({
        organisationId: p.organisationId, entityId: p.entityId, recipientPersonId: p.spenderPersonId, kind: "document_missing",
        subjectType: "expense", subjectId: p.expenseId, dedupeKey: `card_prompt:${p.movementId}`,
        facts: { supplier: p.supplier, amount: { cents: p.amountCents, currency: p.currency }, date: p.date, opens: "camera" },
      });
      if (created) out.sent += 1;
      else out.already += 1;
    } catch (error) {
      out.failed += 1;
      log("mobile-home.card_prompt_failed", { movementId: p.movementId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return out;
}
