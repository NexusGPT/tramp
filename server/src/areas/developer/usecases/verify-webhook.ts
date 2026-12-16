import { ApiFailure } from "../../../ports/http.js";
import { activateWebhook, getWebhook } from "../adapters/webhook-store.js";
import { matchesHash } from "../domain/secrets.js";
import { webhookView } from "./create-webhook.js";
import type { WebhookDeps, WebhookView } from "./create-webhook.js";

/**
 * POST /v1/webhooks/{webhookId}/verify (verifyWebhook, DEV-19): only the exact challenge tramp posted activates the
 * subscription. A wrong challenge answers `invalid` and leaves it `pending_verification`; nothing is sent either way.
 */
export async function verifyWebhook(deps: Pick<WebhookDeps, "db" | "clock">, input: { organisationId: string; webhookId: string; challenge: string }): Promise<{ success: true; webhook: WebhookView }> {
  const hook = await getWebhook(deps.db, input.organisationId, input.webhookId);
  if (hook === null) throw new ApiFailure("not_found", "not found");
  if (hook.state === "active") return { success: true, webhook: webhookView(hook) };
  if (hook.state !== "pending_verification" || hook.challengeSha256 === null || !matchesHash(input.challenge, hook.challengeSha256)) {
    throw new ApiFailure("invalid", "wrong challenge", { fields: [{ path: "/challenge", problem: "not the challenge tramp sent" }] });
  }
  const active = await activateWebhook(deps.db, input.organisationId, input.webhookId, deps.clock.now());
  return { success: true, webhook: webhookView(active) };
}
