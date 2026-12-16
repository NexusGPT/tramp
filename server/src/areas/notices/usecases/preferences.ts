import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { CHANNELS, catalogue, GROUPS } from "../domain/catalogue.js";
import { effectivePreferences, groupsForRole, refusalOf } from "../domain/preferences.js";
import { channelsOff } from "../store/organisation.js";
import { savePreference, savedPreferences } from "../store/preferences.js";
import { parsed } from "./list-notices.js";
import { sendNotice } from "./send-notice.js";

const Change = z.object({ group: z.enum(GROUPS), channel: z.enum(CHANNELS), on: z.boolean().optional(), rhythm: z.enum(["immediate", "daily", "weekly"]).optional() }).strict();
const UpdateBody = z.object({ preferences: z.array(Change).min(1).max(50), slackEmail: z.email().optional() }).strict();
const TestBody = z.object({ channel: z.enum(CHANNELS) }).strict();

/** The person's view (screen 4.2): groups the role sees × channels, rhythm, mandatory locks, channels available. */
async function view(ctx: UseCaseContext) {
  const s = sessionOf(ctx);
  const saved = await savedPreferences(dbOf(ctx).pool, { organisationId: s.organisationId, personId: s.personId });
  return {
    id: s.personId,
    groups: groupsForRole(s.access),
    preferences: effectivePreferences(s.access, saved).map((p) => ({ ...p, locked: p.group === "security" })),
    mandatoryKinds: catalogue().filter((k) => k.mandatory).map((k) => ({ kind: k.kind, group: k.group, reason: k.group === "security" ? "Required: security" : "Required: approval you must give" })),
    // organisation.channels_off and the chat connections have no store yet (core seam): push and email are available.
    channelsAvailable: ["push", "email"],
  };
}

/** GET /v1/me/notice-preferences (getNoticePreferences). */
export const getNoticePreferences = (ctx: UseCaseContext) => view(ctx);

/**
 * PUT /v1/me/notice-preferences (updateNoticePreferences): saves the person's own choices only (rule 7.4: an admin
 * cannot choose for anyone; no request takes another personId). Turning a mandatory group off answers `invalid`.
 */
export async function updateNoticePreferences(ctx: UseCaseContext, body: unknown) {
  const b = parsed(UpdateBody, body, "body");
  const s = sessionOf(ctx);
  if (b.slackEmail !== undefined) throw new ApiFailure("not_built", "updateNoticePreferences: slackEmail needs the column person.slack_email (no column yet)");
  const off = await channelsOff(dbOf(ctx).pool, s.organisationId);
  const refused = b.preferences.map((c, i) => ({ i, why: refusalOf(c, off, s.access) })).filter((r) => r.why !== null);
  if (refused.length > 0) throw new ApiFailure("invalid", refused[0]?.why ?? "invalid", { fields: refused.map((r) => ({ path: `/body/preferences/${r.i}`, problem: r.why ?? "" })) });
  const db = dbOf(ctx);
  const current = effectivePreferences(s.access, await savedPreferences(db.pool, { organisationId: s.organisationId, personId: s.personId }));
  const at = ctx.ports.clock.now();
  await withTransaction(db, async (client) => {
    for (const c of b.preferences) {
      const was = current.find((p) => p.group === c.group && p.channel === c.channel);
      await savePreference(client, { id: `npf_${randomBody(20)}`, organisationId: s.organisationId, personId: s.personId, group: c.group, channel: c.channel, on: c.on ?? was?.on ?? true, rhythm: c.rhythm ?? was?.rhythm ?? "immediate", at });
    }
  });
  return view(ctx);
}

/** POST /v1/me/notice-preferences/test (sendTestNotice): one test notice on one channel; its delivery's state. */
export async function sendTestNotice(ctx: UseCaseContext, body: unknown) {
  const b = parsed(TestBody, body, "body");
  const s = sessionOf(ctx);
  const sent = await sendNotice(
    { db: dbOf(ctx), ports: ctx.ports, env: ctx.env, onlyChannel: b.channel },
    { organisationId: s.organisationId, entityId: null, recipientPersonId: s.personId, kind: "test_notice", subjectType: "none", subjectId: null, facts: { channel: b.channel }, dedupeKey: `test_notice:${s.personId}:${b.channel}:${ctx.ports.clock.now()}` },
  );
  const rows = await dbOf(ctx).pool.query<{ state: string; error_code: string | null }>(
    `SELECT state, error_code FROM notice_delivery WHERE organisation_id = $1 AND notice_id = $2 AND channel = $3`,
    [s.organisationId, sent.noticeId, b.channel],
  );
  const d = rows.rows[0];
  if (d?.state === "failed") throw new ApiFailure("upstream_down", `the ${b.channel} channel did not answer: ${d.error_code ?? "unknown"}`);
  return { id: sent.noticeId, channel: b.channel, state: d?.state ?? "skipped_no_target" };
}
