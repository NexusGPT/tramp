import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import { moveProblem } from "../domain/people-rules.js";
import type { PersonState } from "../domain/people-rules.js";
import { bodyOf, idList, oneOf, optId, text } from "../input.js";
import { requireOwned } from "../owned.js";
import { readPeople } from "../stores/people.js";
import { endSessionsOf } from "../stores/sessions.js";
import { handOverApprovals } from "./hand-over.js";
import { listRecords, updateRecord } from "../stores/records.js";
import type { Rec } from "../stores/records.js";
import { viewsOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";
import { invitePeople } from "./invite.js";

/** The header of the people import file (getPeopleTemplate, importPeople). */
const TEMPLATE = "name,email,baseRoleId,externalFirm";
const MAX_IMPORT_ROWS = 500;

async function movePeople(ctx: UseCaseContext, raw: unknown, to: "inactive" | "active"): Promise<{ id: string; people: PersonView[]; handOver: string | null }> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const ids = idList(b, "personIds", "per");
  if (ids === null || ids === undefined || ids.length === 0) throw new ApiFailure("invalid", "personIds is required");
  const handOver = to === "active" ? null : b.handOver === "manager" ? "manager" : optId(b, "handOver", "per");
  if (handOver === undefined || (to === "inactive" && typeof handOver !== "string")) throw new ApiFailure("invalid", "handOver is `manager` or a person id");
  await requireOwned(area.pool, area.organisationId, "person", [...ids, handOver === "manager" ? null : handOver]);
  const people = await readPeople(area.pool, area.organisationId, ids);
  for (const p of people) {
    const problem = moveProblem({ from: p.status as PersonState, to, self: p.id === area.session.personId, owner: p.owner });
    if (problem !== null) throw new ApiFailure("conflict", `${p.name}: ${problem}`);
  }
  await tx(area, async (client) => {
    await client.query(`UPDATE person SET status = $3 WHERE organisation_id = $1 AND id = ANY($2::text[])`, [area.organisationId, ids, to]);
    // H4: a deactivated person's open sessions end at once (and core/access.ts gives an inactive person none).
    if (to === "inactive") await endSessionsOf(client, area.organisationId, ids);
    // R9: their open approval tasks go to the hand-over person, in this same transaction (optional port).
    if (to === "inactive" && typeof handOver === "string") await handOverApprovals(client, area.organisationId, people, handOver);
  });
  await refresh(area);
  return { id: ids[0] ?? "", people: await viewsOf(area, await readPeople(area.pool, area.organisationId, ids)), handOver: handOver ?? null };
}

/**
 * POST /v1/people/deactivate (R8, R9): `{ personIds, handOver }`; each becomes inactive. Nobody deactivates themself,
 * the owner never. `handOver` (`manager` or a person id) names who takes the open items: each area reads it (seam).
 */
export async function deactivatePeople(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; people: PersonView[]; handOver: string | null }> {
  return movePeople(ctx, raw, "inactive");
}

/** POST /v1/people/reactivate (R8): `{ personIds }`; each inactive or on-hold person becomes active again. */
export async function reactivatePeople(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; people: PersonView[]; handOver: string | null }> {
  return movePeople(ctx, raw, "active");
}

export async function getPeopleTemplate(): Promise<{ csv: string; columns: string[] }> {
  return { csv: `${TEMPLATE}\n`, columns: TEMPLATE.split(",") };
}

/** POST /v1/people/import: `{ csv }` in the template's columns; every row becomes a DRAFT person (publishDrafts invites). */
export async function importPeople(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; people: PersonView[] }> {
  const lines = text(bodyOf(raw), "csv", { max: 500_000 }).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  if (lines[0]?.replace(/\s/g, "") !== TEMPLATE) throw new ApiFailure("invalid", `the first line must be ${TEMPLATE}`);
  const rows = lines.slice(1);
  if (rows.length === 0 || rows.length > MAX_IMPORT_ROWS) throw new ApiFailure("invalid", `1 to ${MAX_IMPORT_ROWS} people per file`);
  const people = rows.map((l) => {
    const [name = "", email = "", baseRoleId = "", externalFirm = ""] = l.split(",").map((c) => c.trim());
    return { name, email, draft: true, ...(baseRoleId === "" ? {} : { baseRoleId }), ...(externalFirm === "" ? {} : { externalFirm }) };
  });
  return invitePeople(ctx, { people });
}

/** POST /v1/provisioning/ended/{personId}/decision: `remove` (R8 -> removed) or `keep`; closes the person's ended_in_hr issue. */
export async function decideEnded(ctx: UseCaseContext, personId: string, raw: unknown): Promise<{ personId: string; decision: string; closed: number }> {
  const area = await openArea(ctx);
  const decision = oneOf(bodyOf(raw), "decision", ["remove", "keep"] as const);
  if (decision === undefined) throw new ApiFailure("invalid", "decision is `remove` or `keep`");
  const open = await listRecords(area.pool, "sync_issue", area.organisationId, "person_id = $2 AND cause = 'ended_in_hr' AND closed_at IS NULL", [personId]);
  if (open.length === 0) throw new ApiFailure("conflict", "no ended-in-HR question is open for this person");
  const person = (await readPeople(area.pool, area.organisationId, [personId]))[0];
  if (decision === "remove" && person !== undefined) {
    const problem = moveProblem({ from: person.status as PersonState, to: "removed", self: personId === area.session.personId, owner: person.owner });
    if (problem !== null) throw new ApiFailure("conflict", problem);
  }
  await tx(area, async (client) => {
    if (decision === "remove") await client.query(`UPDATE person SET status = 'removed' WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId]);
    for (const i of open) await updateRecord(client, "sync_issue", area.organisationId, i.id, { closedAt: area.now });
  });
  await refresh(area);
  return { personId, decision, closed: open.length };
}

/** GET /v1/provisioning/issues: the open sync questions, of one connection when `connectionId` is given. */
export async function listSyncIssues(ctx: UseCaseContext, query: unknown): Promise<{ issues: Rec[] }> {
  const area = await openArea(ctx);
  const connectionId = optId(bodyOf(query), "connectionId", "con");
  const issues = typeof connectionId === "string"
    ? await listRecords(area.pool, "sync_issue", area.organisationId, "closed_at IS NULL AND connection_id = $2", [connectionId])
    : await listRecords(area.pool, "sync_issue", area.organisationId, "closed_at IS NULL");
  return { issues };
}

/** POST /v1/people/{personId}/second-step/reset: removes the person's authenticators and trusted devices (SEC-14 sets one up again). */
export async function resetSecondStep(ctx: UseCaseContext, personId: string): Promise<{ personId: string; authenticators: number; devices: number }> {
  const area = await openArea(ctx);
  return tx(area, async (client) => {
    const a = await client.query(`DELETE FROM authenticator WHERE organisation_id = $1 AND person_id = $2`, [area.organisationId, personId]);
    const d = await client.query(`UPDATE trusted_device SET revoked_at = $3 WHERE organisation_id = $1 AND person_id = $2 AND revoked_at IS NULL`, [area.organisationId, personId, area.now]);
    // SEC-16 (svc-security-sign-in): the next sign-in sets a second step up again from this instant.
    await client.query(`UPDATE person SET second_step_reset_at = $3 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId, area.now]);
    return { personId, authenticators: a.rowCount ?? 0, devices: d.rowCount ?? 0 };
  });
}
