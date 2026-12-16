import type pg from "pg";
import type { Ports, PushNotice, ServerEnv } from "../../../ports/index.js";
import { CHANNEL_ORDER, kindOf, type Channel } from "../domain/catalogue.js";
import { linkSecret, sign } from "../domain/tokens.js";
import { recordAttempt, type DeliveryRow } from "../store/deliveries.js";
import type { NoticeRow } from "../store/notices.js";
import { deliverEmail } from "./email-sink.js";
import { chatConnectionsOf, chatTargetOf } from "../store/chat.js";
import { chatChannel } from "./registry.js";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;
/** The two settings a link needs: the signing secret and the public address. */
export type LinkEnv = Pick<ServerEnv, "TRAMP_FILES_LINK_SECRET" | "TRAMP_PUBLIC_URL">;

/** The push target of a subject: version 1's push opens a payment or a bill only (PushNotice.target). */
export function pushTargetOf(subjectType: string, subjectId: string | null): PushNotice["target"] | null {
  if (subjectId === null) return null;
  if (subjectType === "movement") return { kind: "movement", movementId: subjectId };
  if (subjectType === "bill") return { kind: "bill", billId: subjectId };
  return null;
}

/** Who each channel reaches for one person: push → their phones, email → their address, chat → the adapter's answer. */
export async function targetsOf(db: Db, q: { organisationId: string; personId: string; subjectType: string; subjectId: string | null }): Promise<Partial<Record<Channel, string | null>>> {
  const person = await db.query<{ email: string }>(`SELECT email FROM person WHERE organisation_id = $1 AND id = $2 AND status <> 'removed'`, [q.organisationId, q.personId]);
  const phones = await db.query<{ device_id: string }>(`SELECT device_id FROM device_registration WHERE person_id = $1 ORDER BY device_id`, [q.personId]);
  const out: Partial<Record<Channel, string | null>> = {
    email: person.rows[0]?.email ?? null,
    push: phones.rows.length > 0 && pushTargetOf(q.subjectType, q.subjectId) !== null ? phones.rows.map((r) => r.device_id).join(",") : null,
  };
  const live = await chatConnectionsOf(db, q.organisationId);
  for (const name of ["slack", "teams", "google_chat"] as const) {
    const adapter = chatChannel(name);
    // No connection of the tool, or Teams without tramp added to a team (NOTE-32): nothing to post to.
    const c = live.find((x) => x.kind === name);
    if (c === undefined || (name === "teams" && c.teamsAppInstalled !== true)) {
      out[name] = null;
      continue;
    }
    const who = { organisationId: q.organisationId, personId: q.personId };
    out[name] = adapter === undefined ? null : adapter.targetOf ? await adapter.targetOf(db, who) : await chatTargetOf(db, { channel: name, ...who });
  }
  return out;
}

/** The one signed link of a notice (rule 7.9): GET /v1/links/{token} on the public address. */
export function noticeLink(env: LinkEnv, notice: Pick<NoticeRow, "id">): string {
  const token = sign(linkSecret(env.TRAMP_FILES_LINK_SECRET), "link", [notice.id]);
  return `${(env.TRAMP_PUBLIC_URL ?? "http://localhost").replace(/\/$/, "")}/v1/links/${token}`;
}
export function unsubscribeLink(env: LinkEnv, q: { personId: string; group: string; channel: Channel; mandatory: boolean }): string | null {
  if (q.mandatory) return null;
  const token = sign(linkSecret(env.TRAMP_FILES_LINK_SECRET), "unsubscribe", [q.personId, q.group, q.channel]);
  return `${(env.TRAMP_PUBLIC_URL ?? "http://localhost").replace(/\/$/, "")}/v1/unsubscribe/${token}`;
}

/**
 * One attempt of one queued delivery, through its channel's adapter; the outcome is written on the row
 * (sent, or failed with the adapter's error code). Never throws: a failed channel never stops the others.
 */
export async function attempt(db: Db, deps: { ports: Ports; env: LinkEnv; log?: (e: string, f: Record<string, unknown>) => void }, n: NoticeRow, d: DeliveryRow): Promise<"sent" | "failed"> {
  const kind = kindOf(n.kind);
  const title = kind.title(n.facts);
  const body = kind.body(n.facts);
  const at = deps.ports.clock.now();
  try {
    let providerMessageId: string;
    if (d.channel === "push") {
      const target = pushTargetOf(n.subjectType, n.subjectId);
      if (target === null) throw new Error("push_target_unsupported");
      const phones = await db.query<{ push_token: string }>(`SELECT push_token FROM device_registration WHERE person_id = $1 AND device_id = ANY($2)`, [n.recipientPersonId, d.target.split(",")]);
      const res = await deps.ports.push.notify({ deviceTokens: phones.rows.map((r) => r.push_token), title, body, target });
      providerMessageId = `push-${res.delivered}`;
    } else if (d.channel === "email") {
      const unsubscribe = unsubscribeLink(deps.env, { personId: n.recipientPersonId ?? "", group: n.group, channel: "email", mandatory: n.mandatory });
      providerMessageId = deliverEmail({ to: d.target, title, body, link: noticeLink(deps.env, n), unsubscribeLink: unsubscribe, noticeId: n.id }).providerMessageId;
    } else {
      const adapter = chatChannel(d.channel);
      if (adapter === undefined) throw new Error(`${d.channel}_not_connected`);
      providerMessageId = (await adapter.send({ target: d.target, title, body, linkUrl: noticeLink(deps.env, n), kind: n.kind, noticeId: n.id })).providerMessageId;
    }
    await recordAttempt(db, { organisationId: d.organisationId, id: d.id, state: "sent", providerMessageId, errorCode: null, at });
    return "sent";
  } catch (err) {
    const code = (err instanceof Error ? err.message : String(err)).slice(0, 80);
    deps.log?.("notice.delivery_failed", { deliveryId: d.id, channel: d.channel, error: code });
    await recordAttempt(db, { organisationId: d.organisationId, id: d.id, state: "failed", providerMessageId: null, errorCode: code, at });
    return "failed";
  }
}

/** Sorts deliveries in the channel order of rule 7.7 (push first). */
export const byChannelOrder = (a: { channel: Channel }, b: { channel: Channel }) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel);
