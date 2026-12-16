import type { AuthApi, OrganisationApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, newId, openSessionFor, withTransaction } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { meOf, useSignInCode } from "./open-session.js";

type Body = z.infer<typeof OrganisationApi.CreateOrganisationBody>;
interface NewIds {
  organisation: string;
  entity: string;
  person: string;
}

/**
 * POST /v1/organisation (open route): Sign up. docs/CONTRACT.md "## Organisation model", "Sign-up": the
 * organisation, its first entity, and the person as `finance_lead` with the whole organisation, in lone mode.
 *
 * Order, and why:
 * 1. api-auth's ONE code check (`useSignInCode`: the same wrong-code count and lock as openSession) runs first and
 *    holds the address's lock while `work` runs: two sign-ups with one email take turns, and nothing is said about
 *    the email before the caller proved it is theirs (no account listing).
 * 2. `work`: one email belongs to one organisation in version 1.
 *    An email held by a person who is not removed answers `conflict`, and the code stays unused (work threw).
 *    Otherwise the three rows land in ONE transaction.
 * 3. Still inside work, after that commit: the session opens (server-core's openSessionFor reads the committed
 *    person) and Me is built. The code is used up only when all of it succeeded: if the session fails, the code
 *    stays and openSession can still use it. The event-log row is server-core's (WRITE_RECORDS.createOrganisation).
 */
export async function createOrganisation(ctx: UseCaseContext, input: RouteInput<undefined, undefined, Body>): Promise<z.infer<typeof AuthApi.SessionResponse>> {
  const body = input.body;
  const db = dbOf(ctx);
  const ids: NewIds = { organisation: newId("organisation"), entity: newId("entity"), person: newId("person") };
  return useSignInCode(db, ctx.ports.clock, { email: body.email, code: body.code }, async (email) => {
    await saveOrganisation(db, ids, { ...body, email }, ctx.ports.clock.now());
    const opened = await openSessionFor(db, ctx.ports.clock, { email, name: body.personName });
    if (opened === null || opened.personId !== ids.person) {
      throw new ApiFailure("internal", `createOrganisation: organisation ${ids.organisation} saved, but the session opened for ${opened?.personId ?? "nobody"}`);
    }
    return { token: opened.token, expiresAt: opened.expiresAt, me: await meOf(db, ctx.env, ids.person) };
  });
}

async function saveOrganisation(db: CoreDatabase, ids: NewIds, body: Body, now: string): Promise<void> {
  await withTransaction(db, async (client) => {
    const taken = await client.query(`SELECT 1 FROM person WHERE lower(email) = lower($1) AND status <> 'removed' LIMIT 1`, [body.email]);
    if ((taken.rowCount ?? 0) > 0) throw new ApiFailure("conflict", "this email already belongs to an organisation: sign in instead");
    await client.query(
      `INSERT INTO organisation (id, name, has_subsidiaries, entity_word_singular, entity_word_plural, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
      [ids.organisation, body.organisationName, body.hasSubsidiaries, body.entityWord.singular, body.entityWord.plural, now],
    );
    await client.query(`INSERT INTO entity (id, organisation_id, name, mailbox, created_at) VALUES ($1, $2, $3, NULL, $4)`, [ids.entity, ids.organisation, body.firstEntityName, now]);
    // 'active': the person proved the email with the code just now (PersonStatus: "signed in at least once").
    await client.query(
      `INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ($1, $2, $3, $4, 'active', 'finance_lead', true, $5)`,
      [ids.person, ids.organisation, body.personName, body.email, now],
    );
  });
}
