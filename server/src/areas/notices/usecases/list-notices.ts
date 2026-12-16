import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { GROUPS, kindOf } from "../domain/catalogue.js";
import { NOTICES_PAGE } from "../domain/constants.js";
import { foreignIds, listForPerson, markRead, unreadCount, type NoticeRow } from "../store/notices.js";

const ListQuery = z
  .object({ group: z.enum(GROUPS).optional(), unreadOnly: z.enum(["true", "false"]).optional(), cursor: z.iso.datetime({ offset: true }).optional() })
  .strict();
const ReadBody = z.union([z.object({ noticeIds: z.array(z.string().regex(/^ntc_[0-9a-z]{6,40}$/)).min(1).max(500) }).strict(), z.object({ all: z.literal(true) }).strict()]);

export function parsed<T>(schema: z.ZodType<T>, value: unknown, at: string): T {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw new ApiFailure("invalid", "the request does not match the contract", { fields: r.error.issues.map((i) => ({ path: `/${at}/${i.path.join("/")}`, problem: i.message })) });
  return r.data;
}

/** One notice as screen 4.1 shows it: title, entity, amount, time, read state, and the item it opens. */
export function noticeView(n: NoticeRow) {
  const kind = kindOf(n.kind);
  return {
    id: n.id, kind: n.kind, group: n.group, title: kind.title(n.facts), body: kind.body(n.facts), entityId: n.entityId,
    subjectType: n.subjectType, subjectId: n.subjectId, linkPath: n.linkPath, mandatory: n.mandatory, createdAt: n.createdAt, readAt: n.readAt,
  };
}

/** GET /v1/notices (listNotices): the person's own notices, newest first, and the unread count of the bell. */
export async function listNotices(ctx: UseCaseContext, query: unknown) {
  const q = parsed(ListQuery, query, "query");
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const scope = { organisationId: s.organisationId, personId: s.personId, entityIds: s.entityIds };
  const rows = await listForPerson(db, { ...scope, group: q.group ?? null, unreadOnly: q.unreadOnly === "true", before: q.cursor ?? null, limit: NOTICES_PAGE + 1 });
  const page = rows.slice(0, NOTICES_PAGE);
  return { notices: page.map(noticeView), nextCursor: rows.length > NOTICES_PAGE ? (page.at(-1)?.createdAt ?? null) : null, unreadCount: await unreadCount(db, scope) };
}

/** POST /v1/notices/read (markNoticesRead): marks the person's own notices; another person's id answers not_found. */
export async function markNoticesRead(ctx: UseCaseContext, body: unknown) {
  const b = parsed(ReadBody, body, "body");
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if ("noticeIds" in b && (await foreignIds(db, { organisationId: s.organisationId, personId: s.personId, ids: b.noticeIds })).length > 0) throw notFound();
  const marked = await markRead(db, { organisationId: s.organisationId, personId: s.personId, ids: "noticeIds" in b ? b.noticeIds : "all", at: ctx.ports.clock.now() });
  // `id` names the record the event log files for this write (hooks.ts): the first notice marked, else the person.
  return { id: marked[0] ?? s.personId, marked: marked.length };
}
