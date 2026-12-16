import { recordId } from "./ids.js";
import type { Db } from "./db.js";
import type { ExpenseFacts } from "./load.js";
import { euroOfPayment } from "./money.js";
import { loadVersion } from "./policy-store.js";
import type { PolicyVersion } from "./policy-store.js";
import { KINDS, requiredKinds } from "./rules.js";
import type { RequirementKind } from "./rules.js";

/** One requirement of an expense: what it needs, and where it stands (expenses.md `requirement`). */
export interface Requirement {
  id: string | null;
  kind: RequirementKind;
  state: "missing" | "met" | "dismissed" | "exempted" | "declared";
}

/** A person's choice on a requirement is permanent (section 7: "Dismissing a requirement is permanent"). */
const KEPT = new Set(["dismissed", "declared", "exempted"]);

/** The facts that meet each kind: a paired receipt, a memo, an attendee, a structured file. */
async function metKinds(db: Db, x: ExpenseFacts): Promise<Set<RequirementKind>> {
  const met = new Set<RequirementKind>();
  const docs = await db.query<{ source: string }>(
    `SELECT d.source FROM pair p JOIN document d ON d.id = p.document_id WHERE p.movement_id = $1 AND p.entity_id = $2 AND p.state <> 'rejected'`,
    [x.movementId, x.entityId],
  );
  if (docs.rows.some((d) => d.source !== "structured_file")) met.add("receipt");
  if (docs.rows.some((d) => d.source === "structured_file")) met.add("structured_file");
  if (x.memo !== null && x.memo.trim().length > 0) met.add("memo");
  const a = await db.query(`SELECT 1 FROM expense_attendee WHERE expense_id = $1 AND organisation_id = $2 LIMIT 1`, [x.id, x.organisationId]);
  if (a.rows.length > 0) met.add("attendees");
  return met;
}

/** The policy that sets an expense's requirements: the published version of its entity, or null (the defaults). */
export async function publishedFor(db: Db, x: Pick<ExpenseFacts, "organisationId" | "entityId">): Promise<PolicyVersion | null> {
  return loadVersion(db, x.organisationId, x.entityId, "published");
}

/** last4 of the expense's card, for the conditions on a card. */
async function last4Of(db: Db, x: ExpenseFacts): Promise<string | null> {
  if (x.bankCardId === null) return null;
  const r = await db.query<{ last4: string }>(`SELECT last4 FROM bank_card WHERE id = $1 AND organisation_id = $2`, [x.bankCardId, x.organisationId]);
  return r.rows[0]?.last4 ?? null;
}

/** The requirements of an expense now: required kinds from the policy, state from the facts, a person's choice kept. */
export async function requirementsOf(db: Db, x: ExpenseFacts, policy?: PolicyVersion | null): Promise<Requirement[]> {
  const version = policy === undefined ? await publishedFor(db, x) : policy;
  const euro = await euroOfPayment(x);
  const kinds = requiredKinds(version === null ? null : version.rules, { amountCents: euro?.cents ?? null, counterparty: x.counterparty, last4: await last4Of(db, x) });
  const stored = await db.query<{ id: string; kind: RequirementKind; state: Requirement["state"] }>(
    `SELECT id, kind, state FROM requirement WHERE expense_id = $1 AND organisation_id = $2`,
    [x.id, x.organisationId],
  );
  const met = await metKinds(db, x);
  return KINDS.filter((k) => kinds.includes(k) || stored.rows.some((s) => s.kind === k && KEPT.has(s.state) && s.state !== "exempted")).map((kind) => {
    const row = stored.rows.find((s) => s.kind === kind);
    const state: Requirement["state"] = row && KEPT.has(row.state) ? row.state : met.has(kind) ? "met" : "missing";
    return { id: row?.id ?? null, kind, state };
  });
}

export const missingOf = (reqs: readonly Requirement[]): RequirementKind[] => reqs.filter((r) => r.state === "missing").map((r) => r.kind);

/** Writes the requirements as computed now (one row per kind); a kind no longer required becomes `exempted`. */
export async function saveRequirements(db: Db, x: ExpenseFacts, reqs: readonly Requirement[]): Promise<void> {
  for (const r of reqs) {
    await db.query(
      `INSERT INTO requirement (id, organisation_id, entity_id, expense_id, kind, state)
       SELECT $1, $2, $3, $4, $5, $6 WHERE NOT EXISTS (SELECT 1 FROM requirement WHERE expense_id = $4 AND kind = $5)`,
      [recordId("requirement"), x.organisationId, x.entityId, x.id, r.kind, r.state],
    );
    await db.query(`UPDATE requirement SET state = $3 WHERE expense_id = $1 AND kind = $2 AND state NOT IN ('dismissed', 'declared', 'exempted')`, [x.id, r.kind, r.state]);
  }
  const kinds = reqs.map((r) => r.kind);
  await db.query(`UPDATE requirement SET state = 'exempted' WHERE expense_id = $1 AND NOT (kind = ANY($2::text[])) AND state IN ('missing', 'met')`, [x.id, kinds]);
}

/** Sets one kind's state as a person's choice (`declared`, `dismissed`), creating the row when absent. */
export async function setRequirement(db: Db, x: ExpenseFacts, kind: RequirementKind, state: "declared" | "dismissed", by: string | null): Promise<void> {
  await db.query(
    `INSERT INTO requirement (id, organisation_id, entity_id, expense_id, kind, state, dismissed_by)
     SELECT $1, $2, $3, $4, $5, $6, $7 WHERE NOT EXISTS (SELECT 1 FROM requirement WHERE expense_id = $4 AND kind = $5)`,
    [recordId("requirement"), x.organisationId, x.entityId, x.id, kind, state, by],
  );
  await db.query(`UPDATE requirement SET state = $3, dismissed_by = $4 WHERE expense_id = $1 AND kind = $2`, [x.id, kind, state, by]);
}
