import { ApiFailure } from "../../../ports/http.js";
import { ensureEvent } from "../adapters/delivery-store.js";
import { activeSubscriptionsFor } from "../adapters/webhook-store.js";
import { newV2Id } from "../domain/basics.js";
import type { SecretBox } from "../domain/secret-box.js";
import { NOTICE_EVENTS, noticeObjectProblems } from "../domain/webhook.js";
import type { WebhookDeps } from "./create-webhook.js";
import { deliverNotice } from "./deliver-notice.js";

export interface EmitInput {
  organisationId: string;
  entityId: string | null;
  type: string;
  object: Record<string, string>;
  eventLogId: string | null;
}
export type EmitDeps = Omit<WebhookDeps, "box"> & { box: SecretBox | null };

/**
 * AreaPorts.webhooks.emit (developer-platform.md section 7; CORE-SEAMS-V2 "Developer notices"): one notice of a listed
 * type. Refuses an unknown type, and an object holding anything but ids and kinds (a name, an amount), before any
 * write. Writes the `webhook_event` row, then one delivery attempt to each ACTIVE subscription of the organisation
 * listing the type (active = verified, DEV-19; a pending one gets nothing). Without TRAMP_SECRET_KEY it refuses
 * not_built only when a subscription must be signed for.
 */
export async function emitNotice(deps: EmitDeps, input: EmitInput): Promise<{ eventId: string; reached: number }> {
  if (!NOTICE_EVENTS.includes(input.type)) throw new ApiFailure("invalid", "unknown notice type", { fields: [{ path: "/type", problem: "not one of developer-platform.md 7.2" }] });
  const problems = noticeObjectProblems(input.object);
  if (problems.length > 0) throw new ApiFailure("invalid", "a developer notice carries ids only", { fields: problems });
  const notice = { id: newV2Id("whe"), type: input.type, createdAt: deps.clock.now(), organisationId: input.organisationId, object: { ...input.object } };
  await ensureEvent(deps.db, { ...notice, entityId: input.entityId, eventLogId: input.eventLogId });
  const targets = await activeSubscriptionsFor(deps.db, input.organisationId, input.type, null);
  const box = deps.box;
  if (targets.length > 0 && box === null) throw new ApiFailure("not_built", "needs the TRAMP_SECRET_KEY setting to sign developer notices");
  for (const webhook of targets) await deliverNotice({ ...deps, box: box as SecretBox }, { webhook, notice, attempt: 1 });
  return { eventId: notice.id, reached: targets.length };
}
