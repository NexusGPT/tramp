import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { attempt } from "../channels/deliver.js";
import { CHANNELS, catalogue, type Channel } from "../domain/catalogue.js";
import { chatConnectionsOf, type ChatConnection } from "../store/chat.js";
import { channelsOff, setChannelsOff } from "../store/organisation.js";
import { deliveryById, listDeliveries as listRows, requeue } from "../store/deliveries.js";
import { noticeById } from "../store/notices.js";
import { parsed } from "./list-notices.js";

const LogQuery = z
  .object({
    personId: z.string().regex(/^per_[0-9a-z]{6,40}$/).optional(),
    kind: z.string().max(80).optional(),
    channel: z.enum(CHANNELS).optional(),
    state: z.enum(["queued", "sent", "failed", "skipped_person_off", "skipped_org_off", "skipped_no_target", "held_for_digest"]).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

/** GET /v1/notice-deliveries (listDeliveries): the delivery log of screen 4.8, inside the admin's scope. */
export async function listDeliveries(ctx: UseCaseContext, query: unknown) {
  const q = parsed(LogQuery, query, "query");
  const s = sessionOf(ctx);
  const rows = await listRows(dbOf(ctx).pool, {
    organisationId: s.organisationId, entityIds: s.entityIds, personId: q.personId ?? null, kind: q.kind ?? null,
    channel: q.channel ?? null, state: q.state ?? null, from: q.from ?? null, to: q.to ?? null,
  });
  return { deliveries: rows };
}

/** POST /v1/notice-deliveries/{deliveryId}/resend (resendDelivery): one more try of a delivery that did not leave. */
export async function resendDelivery(ctx: UseCaseContext, params: { deliveryId: string }) {
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const d = await deliveryById(db, { organisationId: s.organisationId, id: params.deliveryId });
  if (d === null) throw notFound();
  const n = await noticeById(db, { organisationId: s.organisationId, id: d.noticeId });
  if (n === null || (n.entityId !== null && !s.entityIds.includes(n.entityId))) throw notFound();
  if (d.state === "sent") throw new ApiFailure("conflict", "this delivery was already sent");
  if (d.target === "none") throw new ApiFailure("conflict", "this delivery has no target to send to");
  await requeue(db, { organisationId: s.organisationId, id: d.id });
  const state = await attempt(db, { ports: ctx.ports, env: ctx.env }, n, { ...d, state: "queued", attempts: 0 });
  return { id: d.id, state };
}

const SettingsBody = z.object({ channelsOff: z.array(z.enum(["push", "email", "slack", "teams"])).max(4) }).strict();

/** One chat tool's state on screen 4.3 (NOTE-26, NOTE-32): not connected, connected, or Teams waiting for a team. */
function chatState(c: ChatConnection | undefined) {
  if (c === undefined) return { state: "not_connected" };
  if (c.kind === "teams" && c.teamsAppInstalled !== true) return { state: "app_not_in_team", hint: "add tramp to a team in Teams", workspace: c.workspaceName };
  return { state: c.state === "connected" ? "connected" : c.state, workspace: c.workspaceName };
}

/** GET /v1/organisation/notice-settings (getNoticeSettings): the channels and their states, the catalogue of kinds. */
export async function getNoticeSettings(ctx: UseCaseContext) {
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const [off, chats] = await Promise.all([channelsOff(db, s.organisationId), chatConnectionsOf(db, s.organisationId)]);
  const onOff = (c: Channel) => (off.includes(c) ? "off" : "on");
  return {
    id: s.organisationId,
    channelsOff: off,
    channels: [
      { channel: "push", state: onOff("push") },
      { channel: "email", state: onOff("email"), sender: "the sign-in sender (question Q1, default a)" },
      ...(["slack", "teams", "google_chat"] as const).map((k) => ({ channel: k, ...chatState(chats.find((c) => c.kind === k)), ...(off.includes(k) ? { off: true } : {}) })),
    ],
    kinds: catalogue().map((k) => ({ kind: k.kind, group: k.group, defaultChannels: k.defaults, mandatory: k.mandatory })),
  };
}

/** PUT /v1/organisation/notice-settings (updateNoticeSettings, NOTE-04): an admin turns channels off for everyone. */
export async function updateNoticeSettings(ctx: UseCaseContext, body: unknown) {
  const b = parsed(SettingsBody, body, "body");
  const s = sessionOf(ctx);
  await setChannelsOff(dbOf(ctx).pool, s.organisationId, [...new Set(b.channelsOff)]);
  return getNoticeSettings(ctx);
}
