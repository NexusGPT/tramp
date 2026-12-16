import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh } from "../area.js";
import { bodyOf, idList, oneOf, optText } from "../input.js";
import { dbOf } from "../../../core/context.js";
import { requireOwned } from "../owned.js";
import { readPeople, readPerson } from "../stores/people.js";
import { markInvited, sendInviteMail } from "./invite-mail.js";
import { personViewOf, viewsOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";

const RESENDABLE = ["draft", "invited", "invite_expired"];

/**
 * POST /v1/people/{personId}/invite: `send_now` (again), `schedule` with `on` (a later date: the daily job of jobs.ts
 * sends it), `cancel` (R8 invited -> removed). A person who has signed in answers conflict.
 */
export async function sendInvite(ctx: UseCaseContext, personId: string, raw: unknown): Promise<PersonView> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const action = oneOf(b, "action", ["send_now", "schedule", "cancel"] as const) ?? "send_now";
  const person = await readPerson(area.pool, area.organisationId, personId);
  if (person === null) throw notFound();
  if (!RESENDABLE.includes(person.status)) throw new ApiFailure("conflict", `${person.name} is ${person.status}: no invite to send`);
  if (action === "schedule") {
    const on = optText(b, "on", 10);
    if (typeof on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(on) || on <= ctx.ports.clock.today()) throw new ApiFailure("invalid", "on is a date after today, like 2026-12-01");
    await area.pool.query(`UPDATE person SET invite_scheduled_on = $3 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId, on]);
  } else if (action === "cancel") {
    await area.pool.query(`UPDATE person SET status = 'removed', invite_scheduled_on = NULL WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId]);
  } else {
    await markInvited(dbOf(ctx), area.organisationId, [personId], area.now);
    await sendInviteMail(dbOf(ctx), ctx.ports, area.organisationId, person.email);
  }
  await refresh(area);
  return personViewOf(area, personId);
}

/** POST /v1/people/publish: the drafts named become invited, and each gets the invite mail. */
export async function publishDrafts(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; people: PersonView[] }> {
  const area = await openArea(ctx);
  const ids = idList(bodyOf(raw), "personIds", "per");
  if (ids === null || ids === undefined || ids.length === 0) throw new ApiFailure("invalid", "personIds is required");
  await requireOwned(area.pool, area.organisationId, "person", ids);
  const people = await readPeople(area.pool, area.organisationId, ids);
  const notDraft = people.filter((p) => p.status !== "draft");
  if (notDraft.length > 0) throw new ApiFailure("invalid", `not drafts: ${notDraft.map((p) => p.name).join(", ")}`);
  await markInvited(dbOf(ctx), area.organisationId, ids, area.now);
  for (const p of people) await sendInviteMail(dbOf(ctx), ctx.ports, area.organisationId, p.email);
  await refresh(area);
  return { id: ids[0] ?? "", people: await viewsOf(area, await readPeople(area.pool, area.organisationId, ids)) };
}
