import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { chatChannel, type ChatChannel } from "../channels/registry.js";
import { catalogue } from "../domain/catalogue.js";
import { linkByEmail } from "../domain/chat-people.js";
import { chatConnection, linkChatUsers, type ChatConnection } from "../store/chat.js";
import { parsed } from "./list-notices.js";

const Rule = z
  .object({
    purpose: z.enum(["business_activity", "all_movements"]),
    channelId: z.string().min(1).max(80),
    kindsOn: z.array(z.string().max(80)).max(50),
    largeMovementAmount: V2.Money.nullable().optional(),
    entityIds: z.array(z.string().regex(/^ent_[0-9a-z]{6,40}$/)).max(200),
  })
  .strict();
const RulesBody = z.object({ rules: z.array(Rule).min(1).max(2) }).strict();
const ChannelsQuery = z.object({ refresh: z.enum(["true", "false"]).optional() }).strict();

/** The organisation's chat connection named by the path, and the adapter that speaks to its tool. */
async function connectionAndAdapter(ctx: UseCaseContext, connectionId: string): Promise<{ c: ChatConnection; adapter: ChatChannel }> {
  const s = sessionOf(ctx);
  const c = await chatConnection(dbOf(ctx).pool, { organisationId: s.organisationId, id: connectionId });
  if (c === null) throw notFound();
  const adapter = chatChannel(c.kind);
  if (adapter === undefined) throw new ApiFailure("not_built", `the ${c.kind} adapter is not built yet (lanes slack-channel, teams-channel)`);
  return { c, adapter };
}

/** GET /v1/connections/{connectionId}/chat-channels (listChatChannels): channels the app can post in. Teams: public only (line 45). */
export async function listChatChannels(ctx: UseCaseContext, params: { connectionId: string }, query: unknown) {
  const q = parsed(ChannelsQuery, query, "query");
  const { c, adapter } = await connectionAndAdapter(ctx, params.connectionId);
  if (adapter.listChannels === undefined) throw new ApiFailure("not_built", `the ${c.kind} adapter lists no channels yet`);
  const all = await adapter.listChannels({ connectionId: c.id, refresh: q.refresh === "true" });
  return { channels: c.kind === "teams" ? all.filter((ch) => !ch.private) : all };
}

/**
 * PUT /v1/connections/{connectionId}/channel-rules (updateChannelRules, NOTE-28, NOTE-33): one rule per purpose.
 * Refused with `invalid`: an unknown kind, a private Teams channel, a Slack channel shared with another company
 * (rule 7.11, a client's name never reaches another company), an entity outside the admin's scope.
 */
export async function updateChannelRules(ctx: UseCaseContext, params: { connectionId: string }, body: unknown) {
  const b = parsed(RulesBody, body, "body");
  const s = sessionOf(ctx);
  const { c, adapter } = await connectionAndAdapter(ctx, params.connectionId);
  const known = new Set(catalogue().map((k) => k.kind));
  const channels = adapter.listChannels ? await adapter.listChannels({ connectionId: c.id, refresh: false }) : [];
  for (const r of b.rules) {
    const unknown = r.kindsOn.filter((k) => !known.has(k));
    if (unknown.length > 0) throw new ApiFailure("invalid", `unknown kind: ${unknown.join(", ")}`, { fields: [{ path: "/body/rules/kindsOn", problem: "unknown kind" }] });
    const ch = channels.find((x) => x.id === r.channelId);
    if (ch === undefined) throw new ApiFailure("invalid", "this channel is not one tramp can post in", { fields: [{ path: "/body/rules/channelId", problem: "unknown channel" }] });
    if (ch.sharedWithOtherCompany) throw new ApiFailure("invalid", "This channel is shared with another company. Pick an internal channel.");
    if (c.kind === "teams" && ch.private) throw new ApiFailure("invalid", "a private Teams channel cannot be picked");
    if (r.entityIds.some((e) => !s.entityIds.includes(e))) throw notFound();
  }
  const saved = await withTransaction(dbOf(ctx), async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`chat_channel_rule:${c.id}`]);
    const out: string[] = [];
    for (const r of b.rules) {
      const name = channels.find((x) => x.id === r.channelId)?.name ?? r.channelId;
      const amount = r.largeMovementAmount ?? null;
      await client.query(`DELETE FROM chat_channel_rule WHERE organisation_id = $1 AND connection_id = $2 AND purpose = $3`, [s.organisationId, c.id, r.purpose]);
      const id = `ccr_${randomBody(20)}`;
      await client.query(
        `INSERT INTO chat_channel_rule (id, organisation_id, connection_id, purpose, channel_id, channel_name, kinds_on, large_movement_amount_cents, large_movement_amount_currency, entity_ids)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, s.organisationId, c.id, r.purpose, r.channelId, name, r.kindsOn, amount?.cents ?? null, amount?.currency ?? null, r.entityIds],
      );
      out.push(id);
    }
    return out;
  });
  return { id: c.id, rules: saved };
}

/** POST /v1/connections/{connectionId}/sync-people (syncChatPeople, NOTE-27): links people to chat users by email. */
export async function syncChatPeople(ctx: UseCaseContext, params: { connectionId: string }) {
  const s = sessionOf(ctx);
  const { c, adapter } = await connectionAndAdapter(ctx, params.connectionId);
  if (adapter.listUsers === undefined) throw new ApiFailure("not_built", `the ${c.kind} adapter lists no users yet`);
  const users = await adapter.listUsers({ connectionId: c.id });
  const db = dbOf(ctx).pool;
  const people = (
    await db.query<{ personId: string; email: string; slackEmail: string | null }>(
      `SELECT id AS "personId", email, slack_email AS "slackEmail" FROM person WHERE organisation_id = $1 AND status = 'active'`,
      [s.organisationId],
    )
  ).rows;
  const { links, notFound: missing } = linkByEmail(users, people);
  const linked = await linkChatUsers(db, { channel: c.kind, organisationId: s.organisationId, links });
  return { id: c.id, linked, notFound: missing.map((u) => ({ id: u.id, name: u.name })) };
}
