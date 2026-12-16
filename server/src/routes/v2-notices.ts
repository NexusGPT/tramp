import { z } from "zod";
import { registerNoticesArea } from "../areas/notices/register.js";
import { slackInbound, teamsInbound } from "../areas/notices/usecases/chat.js";
import { answerConfirmation, listOutsideMessages } from "../areas/notices/usecases/confirmations.js";
import { addSenderAddress, listSenderAddresses, removeSenderAddress, verifySenderAddress } from "../areas/notices/usecases/sender-addresses.js";
import { listChatChannels, syncChatPeople, updateChannelRules } from "../areas/notices/usecases/connections.js";
import { getNoticeSettings, listDeliveries, resendDelivery, updateNoticeSettings } from "../areas/notices/usecases/deliveries.js";
import { oneClickUnsubscribe, openNoticeLink } from "../areas/notices/usecases/links.js";
import { listNotices, markNoticesRead, parsed } from "../areas/notices/usecases/list-notices.js";
import { notBuiltYet } from "../areas/notices/usecases/missing-stores.js";
import { sendOutsideMessage } from "../areas/notices/usecases/outside-messages.js";
import { getNoticePreferences, sendTestNotice, updateNoticePreferences } from "../areas/notices/usecases/preferences.js";
import { getReminders, sendReminders } from "../areas/notices/usecases/reminders.js";
import { ctxOf } from "../core/index.js";
import { tokenCallOf } from "../core/token-auth.js";
import type { RouteRegistrar } from "../ports/index.js";

const DeliveryParams = z.object({ deliveryId: z.string().regex(/^ndl_[0-9a-z]{6,40}$/) }).strict();
const ConnectionParams = z.object({ connectionId: z.string().regex(/^con_[0-9a-z]{6,40}$/) }).strict();
const SenderParams = z.object({ senderAddressId: z.string().regex(/^sad_[0-9a-z]{6,40}$/) }).strict();
const ConfirmationParams = z.object({ confirmationId: z.string().regex(/^pcf_[0-9a-z]{6,40}$/) }).strict();
const TokenParams = z.object({ token: z.string().min(10).max(2000) }).strict();

/**
 * Route file of lane svc-notices: every route of contracts/src/v2/route-table.ts whose file is "v2-notices"
 * (notifications.md section 6). Thin: one use case per route. The core has checked the session, the scope of every
 * path id and the route's action before a handler runs (server/src/core/hooks.ts). A route whose store has no table
 * yet answers 501 not_built naming that store (usecases/missing-stores.ts).
 */
export default function routes(r: RouteRegistrar): void {
  registerNoticesArea({ env: r.env, ports: r.ports, db: r.db ?? null });
  r.serve("GET /v1/notices", async (q) => listNotices(ctxOf(q), q.query));
  r.serve("POST /v1/notices/read", async (q) => markNoticesRead(ctxOf(q), q.body));
  r.serve("GET /v1/me/notice-preferences", async (q) => getNoticePreferences(ctxOf(q)));
  r.serve("PUT /v1/me/notice-preferences", async (q) => updateNoticePreferences(ctxOf(q), q.body));
  r.serve("POST /v1/me/notice-preferences/test", async (q) => sendTestNotice(ctxOf(q), q.body));
  r.serve("GET /v1/organisation/notice-settings", async (q) => getNoticeSettings(ctxOf(q)));
  r.serve("PUT /v1/organisation/notice-settings", async (q) => updateNoticeSettings(ctxOf(q), q.body));
  r.serve("GET /v1/connections/{connectionId}/chat-channels", async (q) => listChatChannels(ctxOf(q), parsed(ConnectionParams, q.params, "params"), q.query));
  r.serve("PUT /v1/connections/{connectionId}/channel-rules", async (q) => updateChannelRules(ctxOf(q), parsed(ConnectionParams, q.params, "params"), q.body));
  r.serve("POST /v1/connections/{connectionId}/sync-people", async (q) => syncChatPeople(ctxOf(q), parsed(ConnectionParams, q.params, "params")));
  r.serve("POST /v1/inbound/slack", async (q) => slackInbound(ctxOf(q), q));
  r.serve("POST /v1/inbound/teams", async (q) => teamsInbound(ctxOf(q), q));
  r.serve("GET /v1/reminders", async (q) => getReminders(ctxOf(q), q.query));
  r.serve("POST /v1/reminders", async (q) => sendReminders(ctxOf(q), q.body));
  r.serve("GET /v1/me/sender-addresses", async (q) => listSenderAddresses(ctxOf(q)));
  r.serve("POST /v1/me/sender-addresses", async (q) => addSenderAddress(ctxOf(q), q.body));
  r.serve("POST /v1/me/sender-addresses/{senderAddressId}/verify", async (q) => verifySenderAddress(ctxOf(q), parsed(SenderParams, q.params, "params"), q.body));
  r.serve("DELETE /v1/me/sender-addresses/{senderAddressId}", async (q) => removeSenderAddress(ctxOf(q), parsed(SenderParams, q.params, "params")));
  r.serve("GET /v1/notice-deliveries", async (q) => listDeliveries(ctxOf(q), q.query));
  r.serve("POST /v1/notice-deliveries/{deliveryId}/resend", async (q) => resendDelivery(ctxOf(q), parsed(DeliveryParams, q.params, "params")));
  r.serve("GET /v1/links/{token}", async (q) => openNoticeLink(ctxOf(q), q, parsed(TokenParams, q.params, "params")));
  r.serve("POST /v1/unsubscribe/{token}", async (q) => oneClickUnsubscribe(ctxOf(q), parsed(TokenParams, q.params, "params")));
  r.serve("POST /v1/confirmations/{confirmationId}", async (q) => answerConfirmation(ctxOf(q), parsed(ConfirmationParams, q.params, "params"), q.body));
  r.serve("POST /v1/outside-messages/drafts", async () => notBuiltYet("draftOutsideMessage"));
  r.serve("POST /v1/outside-messages", async (q) => sendOutsideMessage(ctxOf(q), q.body, { byToken: tokenCallOf(q) !== undefined }));
  r.serve("GET /v1/outside-messages", async (q) => listOutsideMessages(ctxOf(q), q.query));
}
