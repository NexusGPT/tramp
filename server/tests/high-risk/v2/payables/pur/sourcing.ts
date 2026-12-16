/** A sourcing event with two invited suppliers, for PUR-06 and PUR-07 (procurement.md section 6). */
import { expect } from "vitest";
import { call, done, objects, tapToken } from "../kit.js";
import type { Rig, SignedIn } from "../kit.js";

export const EVENT_NAME = "Printing tender 2027";

export async function sourcingWithTwo(rig: Rig, lead: SignedIn, entityId: string, a: string, b: string): Promise<{ eventId: string; tokens: Record<string, string> }> {
  const ev = await call(rig, lead, "createSourcingEvent", { body: { entityId, name: EVENT_NAME, deadline: "2026-12-15", questions: [{ text: "Unit price per 1,000 prints" }] } });
  done(ev, "createSourcingEvent", "create the sourcing event");
  const eventId = String(objects(ev.body, (o) => typeof o.id === "string")[0]?.id ?? "");
  const tokens: Record<string, string> = {};
  for (const supplierId of [a, b]) {
    const { token } = await tapToken(rig, lead, { kind: "sourcing_invite", subjectType: "sourcing_event", subjectId: eventId });
    const inv = await call(rig, lead, "createInvite", { body: { eventId, supplierId, tapToken: token } });
    done(inv, "createInvite", `invite ${supplierId}`);
    const m = /sourcing\/([A-Za-z0-9_-]{8,})/.exec(inv.text);
    expect(m, `the invite of ${supplierId} carries its portal link`).not.toBeNull();
    tokens[supplierId] = m![1]!;
  }
  return { eventId, tokens };
}
