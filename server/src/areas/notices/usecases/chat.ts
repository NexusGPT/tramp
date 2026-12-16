import { V2 } from "@tramp/contracts";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { dbOf, loadSession, rawBodyOf } from "../../../core/index.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { approvalDecide } from "../../../ports/v2/index.js";
import { chatInbound } from "../channels/registry.js";
import { SLACK_SIGNATURE_MAX_AGE_SECONDS } from "../domain/constants.js";
import { slackSignatureValid } from "../domain/tokens.js";
import { personOfChatUser } from "../store/chat.js";

const header = (r: FastifyRequest, name: string): string | undefined => {
  const v = r.headers[name];
  return Array.isArray(v) ? v[0] : v;
};
/** A button's value names its item: "<subject type>:<id>" (rule 7.15, the buttons of a message). */
const SUBJECT = /^([a-z_]{2,30}):([a-z][a-z0-9]{0,7}_[0-9a-z]{6,40})$/;

const SlackBody = z.looseObject({
  type: z.string().optional(),
  challenge: z.string().optional(),
  user: z.looseObject({ id: z.string().optional() }).optional(),
  actions: z.array(z.looseObject({ action_id: z.string().optional(), value: z.string().optional() })).optional(),
});
const TeamsBody = z.looseObject({ from: z.looseObject({ id: z.string().optional() }).optional(), value: z.looseObject({ action: z.string().optional(), subject: z.string().optional() }).optional() });
const bodyOf = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw new ApiFailure("invalid", "the chat payload does not have the expected shape");
  return r.data;
};

/**
 * A chat button as the linked person (rule 7.10): the same approval engine as the app, with the person's own rights.
 * A refusal answers in the contract's words ("You cannot do this."); the engine's absence answers 501.
 */
async function decideAs(ctx: UseCaseContext, linked: { personId: string }, verdict: "approve" | "reject", subject: string | undefined) {
  const m = subject === undefined ? null : SUBJECT.exec(subject);
  if (m === null) return { text: "This button names no item." };
  const loaded = await loadSession(dbOf(ctx), linked.personId);
  if (loaded === null) return { text: "Link your account in tramp first" };
  try {
    const r = await approvalDecide()({ session: loaded.session, subjectType: m[1] ?? "", subjectId: m[2] ?? "", verdict });
    return { text: verdict === "approve" ? "Approved by you" : "Rejected by you", state: r.state };
  } catch (err) {
    if (err instanceof ApiFailure && err.code !== "not_built" && err.code !== "internal") return { text: V2.V2_ERROR_WORDING[err.code] ?? "Something went wrong on our side. Try again." };
    throw err;
  }
}

/**
 * POST /v1/inbound/slack (slackInbound): Slack's signature over the exact bytes is checked first (a wrong signature
 * or a time stamp older than SLACK_SIGNATURE_MAX_AGE_SECONDS answers 401 and writes nothing). A chat user no person
 * is linked to gets "Link your account in tramp first". Approve and Reject run as the linked person (NOTE-29).
 */
export async function slackInbound(ctx: UseCaseContext, request: FastifyRequest) {
  const inbound = chatInbound("slack");
  const secret = inbound?.signingSecret() ?? null;
  const nowSeconds = Math.floor(Date.parse(ctx.ports.clock.now()) / 1000);
  const rawBody = rawBodyOf(request) ?? "";
  const ok = secret !== null && slackSignatureValid({ secret, timestamp: header(request, "x-slack-request-timestamp"), signature: header(request, "x-slack-signature"), rawBody, nowSeconds, maxAgeSeconds: SLACK_SIGNATURE_MAX_AGE_SECONDS });
  if (!ok || inbound === undefined) throw new ApiFailure("signed_out", "the Slack signature is missing, wrong or too old");
  const body = bodyOf(SlackBody, request.body);
  if (body.type === "url_verification") return { challenge: body.challenge ?? "" };
  const slackUserId = body.user?.id;
  if (slackUserId === undefined) return { ok: true };
  const db = dbOf(ctx).pool;
  const linked = inbound.personOf ? await inbound.personOf(db, { chatUserId: slackUserId }) : await personOfChatUser(db, { channel: "slack", chatUserId: slackUserId });
  if (linked === null) return { text: "Link your account in tramp first" };
  const action = body.actions?.find((a) => a.action_id === "approve" || a.action_id === "reject");
  if (action !== undefined) return decideAs(ctx, linked, action.action_id === "approve" ? "approve" : "reject", action.value);
  return { ok: true };
}

/** POST /v1/inbound/teams (teamsInbound): Microsoft's signed token for tramp's bot, else 401 and nothing written (NOTE-34). */
export async function teamsInbound(ctx: UseCaseContext, request: FastifyRequest) {
  const inbound = chatInbound("teams");
  if (inbound?.tokenValid === undefined || !(await inbound.tokenValid(header(request, "authorization")))) {
    throw new ApiFailure("signed_out", "the Teams token is missing or wrong");
  }
  const body = bodyOf(TeamsBody, request.body);
  const teamsUserId = body.from?.id;
  if (teamsUserId === undefined) return { ok: true };
  const db = dbOf(ctx).pool;
  const linked = inbound.personOf ? await inbound.personOf(db, { chatUserId: teamsUserId }) : await personOfChatUser(db, { channel: "teams", chatUserId: teamsUserId });
  if (linked === null) return { text: "Link your account in tramp first" };
  const verdict = body.value?.action;
  if (verdict === "approve" || verdict === "reject") return decideAs(ctx, linked, verdict, body.value?.subject);
  return { ok: true };
}
