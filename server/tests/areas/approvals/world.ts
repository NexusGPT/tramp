/**
 * The shared world of the svc-approvals tests: the high-risk rig (the real service, real route files, real server-core)
 * on a scratch database with the demo seed of 17 Nov 2026 (Camille, member of Centre Aurore; Marc, finance lead of the
 * whole group; the Delvaux bill at step 1 of 2). Without TRAMP_DATABASE_URL a throwaway Postgres is started for the
 * file. Invented data only: every person added here has an example-domain email.
 */
import type { Session } from "../../../src/ports/context.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import { startLocalPostgres, type LocalPostgres } from "../../fixtures/contract/local-postgres.js";
import { money, readValues, startRig, type Rig } from "../../high-risk/rig.js";
import { registerRolePolicy } from "../../../src/core/access.js";
import { call, done, idOf, lit, SEED, type SignedIn } from "../../high-risk/v2/payables/kit.js";

const PAPETERIE = "BE30 0000 0000 0118";
/** A bill read by the rig's fixture reader: Papeterie Ouest, the known bank account, so no warning. */
export const billFixture = (invoiceNumber: string, cents: number) =>
  readValues({ supplier: "Papeterie Ouest", invoiceNumber, total: money(cents), dueOn: "2026-12-12", iban: PAPETERIE });

let pg: LocalPostgres | null = null;

/** One rig for a spec file. Its own Postgres when the run gives none (stopped in stopWorld). */
export async function startWorld(name: string, fixtures: Record<string, ReturnType<typeof billFixture>>): Promise<Rig> {
  if (!process.env.TRAMP_DATABASE_URL) {
    pg = await startLocalPostgres();
    process.env.TRAMP_DATABASE_URL = pg.url("postgres");
  }
  return startRig({ name, seed: true, fixtures });
}

export async function stopWorld(rig: Rig | undefined): Promise<void> {
  await rig?.close();
  if (pg !== null) {
    await pg.stop();
    pg = null;
    delete process.env.TRAMP_DATABASE_URL;
  }
}

/** The session the core builds for a signed-in member of Aurore (the port takes one, as an area caller passes it). */
export function memberSession(who: SignedIn): Session {
  return { personId: who.personId, organisationId: SEED.org, access: { role: "member", scope: { kind: "entities", entityIds: [SEED.aurore] } }, loneMode: false, entityIds: [SEED.aurore] };
}

let n = 0;
/** A pending pay-back row of `payee` (the pay-backs part writes it; only its row is needed here), then submitted. */
export async function submitPayBack(rig: Rig, payee: SignedIn, cents: number): Promise<{ payBackId: string; flowId: string; state: string }> {
  n += 1;
  const payBackId = `pb_aprtest${String(n).padStart(4, "0")}${Date.now().toString(36)}`;
  rig.sql(
    `INSERT INTO pay_back (id, organisation_id, entity_id, kind, state, payee_person_id, submitted_by, merchant, amount_cents, amount_currency, purchase_date, source, submitted_at)
     VALUES (${lit(payBackId)}, ${lit(SEED.org)}, ${lit(SEED.aurore)}, 'purchase', 'pending', ${lit(payee.personId)}, ${lit(payee.personId)}, 'Train Brussels-Namur', ${cents}, 'EUR', '2026-11-14', 'form', now())`,
  );
  const opened = await areaPort("approvals").submit({ session: memberSession(payee), subjectType: "pay_back", subjectId: payBackId, entityId: SEED.aurore, amount: { cents, currency: "EUR" } });
  return { payBackId, ...opened };
}

/** The state of each task of a flow, in position order, straight from the store. */
export function taskStates(rig: Rig, flowId: string): string[] {
  return rig.sql(`SELECT state FROM approval_task WHERE flow_id = ${lit(flowId)} ORDER BY position, id`).map((r) => r[0]!);
}

type Node = Record<string, unknown>;
/** A step that any of these people gives (the engine's tree form). */
export const needs = (id: string, personIds: string[], extra: Node = {}): Node => ({ id, kind: "require_approval", mode: "require_any", approvers: personIds.map((personId) => ({ kind: "person", personId })), ...extra });

/** Publishes `nodes` as the Aurore policy of a subject type, on top of its version in force (as an editor pins it). */
export async function publishTree(rig: Rig, lead: SignedIn, subjectType: string, nodes: Node[]): Promise<{ policyId: string; state: string }> {
  const created = await call(rig, lead, "createPolicy", { body: { entityId: SEED.aurore, subjectType, programId: null, startFrom: "empty" } });
  done(created, "createPolicy", `the Aurore ${subjectType} policy`);
  const policyId = idOf(created.body, "approval_policy", "createPolicy");
  const now = (await call(rig, lead, "getApprovalPoliciesPolicy", { params: { policyId } })).body as { current: { number: number } | null };
  const baseVersion = now.current?.number ?? null;
  done(await call(rig, lead, "saveDraft", { params: { policyId }, body: { tree: { nodes }, baseVersion } }), "saveDraft", "draft");
  const published = await call(rig, lead, "publishPolicy", { params: { policyId }, body: { baseVersion, changeNote: "test" } });
  done(published, "publishPolicy", "publish");
  return { policyId, state: (published.body as { state: string }).state };
}

/**
 * Stand-in for svc-security-roles' role policy: members reach these actions (the core's default gives them to
 * finance leads only), so a test reaches this part's own per-record checks. Answers its unregister.
 */
export function allowMembers(actions: readonly string[]): () => void {
  return registerRolePolicy({ name: "test.members-may", decide: ({ session, action }) => (actions.includes(action) && session.access.role === "member" ? "allow" : "abstain") });
}

/** A pending pay-back row in any organisation and entity, submitted through the port as its payee. */
export async function submitPayBackAs(rig: Rig, session: Session, entityId: string, cents: number): Promise<{ payBackId: string; flowId: string; state: string; taskIds: string[] }> {
  n += 1;
  const payBackId = `pb_aprtest${String(n).padStart(4, "0")}${Date.now().toString(36)}`;
  rig.sql(
    `INSERT INTO pay_back (id, organisation_id, entity_id, kind, state, payee_person_id, submitted_by, merchant, amount_cents, amount_currency, purchase_date, source, submitted_at)
     VALUES (${lit(payBackId)}, ${lit(session.organisationId)}, ${lit(entityId)}, 'purchase', 'pending', ${lit(session.personId)}, ${lit(session.personId)}, 'Taxi', ${cents}, 'EUR', '2026-11-14', 'form', now())`,
  );
  const opened = await areaPort("approvals").submit({ session, subjectType: "pay_back", subjectId: payBackId, entityId, amount: { cents, currency: "EUR" } });
  return { payBackId, ...opened, taskIds: rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(opened.flowId)} ORDER BY position`).map((r) => r[0]!) };
}
