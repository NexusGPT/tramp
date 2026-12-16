import type { FastifyRequest } from "fastify";
import { appendEvent, dbOf, loadSession, notFound, withTransaction } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { bearerToken, personOfToken } from "../../../core/session.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { isChannel, isGroup } from "../domain/catalogue.js";
import { linkSecret, verify } from "../domain/tokens.js";
import { noticeById } from "../store/notices.js";
import { savePreference } from "../store/preferences.js";

/**
 * GET /v1/links/{token} (openNoticeLink, rule 7.9): a link never acts. With no session it answers the sign-in step
 * and the path to come back to; with a session it opens the item only for the notice's own recipient with read on
 * its entity; anyone else gets not_found. An expired link of a screen still leads to the item through sign-in.
 */
export async function openNoticeLink(ctx: UseCaseContext, request: FastifyRequest, params: { token: string }) {
  const parts = verify(linkSecret(ctx.env.TRAMP_FILES_LINK_SECRET), "link", params.token, 1);
  const noticeId = parts?.[0];
  if (noticeId === undefined) throw notFound();
  const db = dbOf(ctx);
  const token = bearerToken(request.headers.authorization);
  const personId = token === null ? null : await personOfToken(db, token, ctx.ports.clock);
  if (personId === null) return { action: "sign_in", next: `/v1/links/${params.token}` };
  const loaded = await loadSession(db, personId);
  if (loaded === null) throw notFound();
  const n = await noticeById(db.pool, { organisationId: loaded.session.organisationId, id: noticeId });
  if (n === null || n.recipientPersonId !== personId || (n.entityId !== null && !loaded.session.entityIds.includes(n.entityId))) throw notFound();
  const expired = Date.parse(ctx.ports.clock.now()) > Date.parse(n.linkExpiresAt);
  return { action: "open", path: n.linkPath, expired };
}

/**
 * POST /v1/unsubscribe/{token} (oneClickUnsubscribe, NOTE-06): turns that one group off for that one channel of
 * the token's person. A mandatory kind's email never carries a token; a security token is refused anyway.
 * Open route: it files its own event-log row (hooks.ts files none for a write with no session).
 */
export async function oneClickUnsubscribe(ctx: UseCaseContext, params: { token: string }) {
  const parts = verify(linkSecret(ctx.env.TRAMP_FILES_LINK_SECRET), "unsubscribe", params.token, 3);
  const p = parts === null ? null : { p: parts[0] ?? "", g: parts[1], c: parts[2] };
  if (p === null || !isGroup(p.g) || !isChannel(p.c)) throw new ApiFailure("invalid", "this unsubscribe link is not valid");
  if (p.g === "security") throw new ApiFailure("invalid", "a security notice cannot be turned off");
  const group = p.g;
  const channel = p.c;
  const db = dbOf(ctx);
  const loaded = await loadSession(db, p.p);
  if (loaded === null) throw new ApiFailure("invalid", "this unsubscribe link is not valid");
  const at = ctx.ports.clock.now();
  const organisationId = loaded.session.organisationId;
  await withTransaction(db, (client) => savePreference(client, { id: `npf_${randomBody(20)}`, organisationId, personId: p.p, group, channel, on: false, rhythm: "immediate", at }));
  await appendEvent(db, { organisationId, personId: p.p, action: "oneClickUnsubscribe", recordId: p.p, at, detail: { group: p.g, channel: p.c } });
  return { id: p.p, group: p.g, channel: p.c, on: false };
}
