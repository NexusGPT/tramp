import type { SettingsApi } from "@tramp/contracts";
import type { z } from "zod";
import { removalBlockers } from "../areas/approvals/usecases/removal.js";
import { dbOf, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { loneModeOf, peopleOf, personViewOf } from "./invite-person.js";

/**
 * DELETE /v1/people/{personId}: Remove a person's access. Only a finance lead, or the lone approver, gets here
 * (route action remove_person, server-core). The row stays, with status 'removed': their approvals and the event
 * log keep naming them, and server-core refuses their session from the next call. Removing someone already
 * removed answers the same person again (a double tap changes nothing). Nobody removes themselves: the
 * organisation would lose the person holding the rights to undo it. Nor is a person removed while an open item would
 * then have nobody but its creator to approve it (approvals.md rule 7): the answer is conflict naming those items.
 */
export async function removePerson(ctx: UseCaseContext, input: RouteInput<z.infer<typeof SettingsApi.PersonParams>, undefined, undefined>): Promise<z.infer<typeof SettingsApi.PersonResponse>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const { personId } = input.params;
  if (personId === session.personId) throw new ApiFailure("not_allowed", "you cannot remove yourself");
  // approvals.md rule 7 (APR-35, HR-APR-05): refused while an open item would keep nobody but its creator to approve
  // it. The check and the update are one transaction, and two removals in one organisation wait for each other, so
  // neither counts on the other person still being there.
  await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`person-removal:${session.organisationId}`]);
    const status = await client.query<{ status: string }>(`SELECT status FROM person WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [personId, session.organisationId]);
    if (status.rows[0] === undefined) throw notFound();
    if (status.rows[0].status === "removed") return;
    const blockers = await removalBlockers(client, { organisationId: session.organisationId, personId });
    if (blockers.count > 0) {
      throw new ApiFailure("conflict", `removing this person leaves ${blockers.count} waiting item(s) with nobody but the person who added them to approve: ${blockers.subjectIds.join(", ")}. Hand their approvals to someone else first.`);
    }
    await client.query(`UPDATE person SET status = 'removed' WHERE id = $1 AND organisation_id = $2`, [personId, session.organisationId]);
  });
  const people = await peopleOf(db.pool, session.organisationId);
  const person = people.find((p) => p.id === personId);
  if (!person) throw notFound();
  return { person: personViewOf(person), loneMode: loneModeOf(people) };
}
