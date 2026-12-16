import { Action, can, initialsOf, isGroupShown, Me } from "@tramp/contracts";
import { AuthApi } from "@tramp/contracts";
import type * as Org from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, endSession, loadSession, openSessionFor, sessionOf } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import { ApiFailure, hasNexus, signInStep } from "../ports/index.js";
import type { RouteInput, ServerEnv, UseCaseContext } from "../ports/index.js";
import type { SignInDecision, SignInStep } from "../ports/v2/index.js";
import { useSignInCode } from "./request-code.js";

export { useSignInCode } from "./request-code.js";

/**
 * The Me answer of one person (getMe, openSession, and createOrganisation's SessionResponse). Every query is
 * bounded by the person's own organisation, read from the session loader (never from an input).
 */
export async function meOf(db: CoreDatabase, env: ServerEnv, personId: string): Promise<Org.Me> {
  const loaded = await loadSession(db, personId);
  if (loaded === null) throw new ApiFailure("signed_out", "the person of this session is removed or gone");
  const { session, status } = loaded;
  const [person, organisation, entities] = await Promise.all([
    db.pool.query<{ name: string; email: string }>(`SELECT name, email FROM person WHERE id = $1 AND organisation_id = $2`, [personId, session.organisationId]),
    db.pool.query<{ name: string; singular: string; plural: string }>(
      `SELECT name, entity_word_singular AS singular, entity_word_plural AS plural FROM organisation WHERE id = $1`,
      [session.organisationId],
    ),
    db.pool.query<{ id: string; name: string }>(`SELECT id, name FROM entity WHERE organisation_id = $1 ORDER BY created_at, id`, [session.organisationId]),
  ]);
  const p = person.rows[0];
  const o = organisation.rows[0];
  if (!p || !o) throw new ApiFailure("internal", `meOf: person ${personId} or its organisation has no row`);
  const inScope = new Set(session.entityIds);
  return Me.parse({
    person: { id: personId, name: p.name, initials: initialsOf(p.name), email: p.email },
    access: session.access,
    organisation: { id: session.organisationId, name: o.name, entityWord: { singular: o.singular, plural: o.plural } },
    entitiesInScope: entities.rows.filter((e) => inScope.has(e.id)).map((e) => ({ id: e.id, name: e.name })),
    loneMode: session.loneMode,
    groupShown: isGroupShown(entities.rows.length),
    entityCount: entities.rows.length,
    rights: Object.fromEntries(Action.options.map((a) => [a, can({ status, access: session.access }, a, session.loneMode)])),
    dataMode: hasNexus(env) ? "full" : "photos_and_files_only",
  });
}

/**
 * POST /v1/auth/session (open). A right code for an address with a person opens a session (an invited person
 * becomes active) and uses the code up. A right code for an address no organisation knows answers
 * needs_organisation and KEEPS the code for createOrganisation; an address whose rows are all removed is refused.
 * A registered sign-in step (ports/v2 registerSignInStep, svc-security-sign-in) may ask a second step: the answer is
 * then { secondStep, pendingToken } (with the iPhone approval's id and number when offered) and no session opens;
 * POST /v1/auth/second-step finishes it. `facts` are the request's IP, browser, country and
 * network (routes/auth.ts reads them with requestFactsOf), recorded on the sign_in row like every other method's.
 */
export async function openSession(
  ctx: UseCaseContext,
  input: RouteInput<undefined, undefined, z.infer<typeof AuthApi.OpenSessionBody>>,
  facts: { ip: string | null; userAgent: string | null; country: string | null; network: string | null } = { ip: null, userAgent: null, country: null, network: null },
): Promise<z.infer<typeof AuthApi.OpenSessionAnswer>> {
  const db = dbOf(ctx);
  return useSignInCode(db, ctx.ports.clock, input.body, async (email) => {
    const rows = (
      await db.pool.query<{ id: string; name: string; status: string }>(
        `SELECT id, name, status FROM person WHERE lower(email) = $1 ORDER BY (status = 'removed'), (status = 'active') DESC, created_at, id`,
        [email],
      )
    ).rows;
    const first = rows[0];
    if (!first) throw new ApiFailure("needs_organisation", "this email has no organisation yet: create one (POST /v1/organisation) with the same code");
    if (first.status === "removed") throw new ApiFailure("not_allowed", "this person was removed from the organisation");
    if (first.status === "inactive") throw new ApiFailure("not_allowed", "this person was deactivated");
    const decision = await stepDecision(signInStep(), { ctx, db, personId: first.id, method: "email_code", deviceToken: input.body.deviceToken ?? null, ...facts });
    if (decision.kind === "second_step") {
      const approval = decision.approval ? { signInApprovalId: decision.approval.id, number: decision.approval.number } : {};
      return AuthApi.SecondStepAsked.parse({ secondStep: decision.methods, pendingToken: decision.pendingToken, ...approval });
    }
    const opened = await openSessionFor(db, ctx.ports.clock, { email, name: first.name });
    if (opened === null) throw new ApiFailure("internal", "openSessionFor found no person for an email that has one");
    return { token: opened.token, expiresAt: opened.expiresAt, me: await meOf(db, ctx.env, opened.personId) };
  });
}

/**
 * F5, SEC-16: the registered sign-in step decides between opening now and a second step. Fail closed: with no step
 * registered no session opens, and a step that throws refuses the sign-in (its error passes through).
 */
export async function stepDecision(step: SignInStep | undefined, input: Parameters<SignInStep["decide"]>[0]): Promise<SignInDecision> {
  if (step === undefined) throw new ApiFailure("not_allowed", "sign-in is closed: no sign-in step is registered");
  return step.decide(input);
}

/**
 * DELETE /v1/auth/session: ends THIS session only. The bearer token is the third argument (the route file reads
 * it from the Authorization header; the core already proved it is a live session).
 */
export async function signOut(ctx: UseCaseContext, _input: RouteInput<undefined, undefined, undefined>, token: string | null): Promise<z.infer<typeof AuthApi.SignOutResponse>> {
  sessionOf(ctx);
  if (token === null) throw new ApiFailure("signed_out", "no bearer token on this call");
  await endSession(dbOf(ctx), token);
  return { signedOut: true };
}

/** GET /v1/me: the signed-in person's Me. */
export async function getMe(ctx: UseCaseContext, _input: RouteInput<undefined, undefined, undefined>): Promise<z.infer<typeof Org.Me>> {
  return meOf(dbOf(ctx), ctx.env, sessionOf(ctx).personId);
}
