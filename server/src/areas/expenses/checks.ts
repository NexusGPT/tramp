import { recordId } from "./ids.js";
import { euroOfPayment } from "./money.js";
import type { Db } from "./db.js";
import type { ExpenseFacts } from "./load.js";
import type { PolicyVersion } from "./policy-store.js";
import { matches } from "./rules.js";
import type { PaymentFacts } from "./rules.js";

export type Verdict = "ok" | "needs_review" | "out_of_policy";

/** One finding of the written rules on a payment: the rule's outcome and the passage it cites (EXP-43). */
export interface Finding {
  ruleId: string;
  verdict: Exclude<Verdict, "ok">;
  reason: string;
  passage: { id: string; number: string; text: string } | null;
}

/** What the flags and limits of a version find on a payment. Pure: nothing is stored (testExpensePolicy uses it). */
export function findingsOf(version: PolicyVersion | null, f: PaymentFacts): Finding[] {
  if (version === null) return [];
  const out: Finding[] = [];
  for (const r of version.rules) {
    if ((r.kind !== "flag" && r.kind !== "limit") || r.appliesTo !== "expense" || !matches(r.conditions, f)) continue;
    const max = (r.effect.maxAmount ?? r.effect.maxPerNight) as { cents?: unknown } | undefined;
    // a limit with an amount fires only above it; a stay's nights are not known, so a night's limit reads the whole payment
    if (r.kind === "limit" && typeof max?.cents === "number" && f.amountCents !== null && f.amountCents <= max.cents) continue;
    const number = (r.effect as { passage?: unknown }).passage;
    const p = typeof number === "string" ? version.passages.find((x) => x.number === number) : undefined;
    const passage = p ? { id: p.id, number: p.number, text: p.text } : null;
    out.push({ ruleId: r.id, verdict: r.outcome ?? "out_of_policy", reason: passage ? `${r.sentence}: ${passage.number} ${passage.text}` : r.sentence, passage });
  }
  return out;
}

const RANK: Record<Verdict, number> = { ok: 0, needs_review: 1, out_of_policy: 2 };
export function worst(verdicts: readonly string[]): Verdict {
  let v: Verdict = "ok";
  for (const x of verdicts) if (x in RANK && RANK[x as Verdict] > RANK[v]) v = x as Verdict;
  return v;
}

/**
 * Re-checks one expense against a version: its rule checks are replaced (an overruled check is a person's decision
 * and stays), then the expense's verdict is the worst of its checks. Called at submission and when a version is
 * published ("A policy change applies to new and waiting expenses"); never on an approved expense.
 */
export async function recheck(db: Db, x: ExpenseFacts, version: PolicyVersion | null, last4: string | null): Promise<Verdict> {
  const euro = await euroOfPayment(x);
  await db.query(`DELETE FROM policy_check WHERE subject_type = 'expense' AND subject_id = $1 AND organisation_id = $2 AND source = 'rule' AND overruled_by IS NULL`, [x.id, x.organisationId]);
  for (const f of findingsOf(version, { amountCents: euro?.cents ?? null, counterparty: x.counterparty, last4 })) {
    await db.query(
      `INSERT INTO policy_check (id, organisation_id, entity_id, subject_type, subject_id, source, verdict, reason, cited_passage_id)
       VALUES ($1, $2, $3, 'expense', $4, 'rule', $5, $6, $7)`,
      [recordId("policy_check"), x.organisationId, x.entityId, x.id, f.verdict, f.reason, f.passage?.id ?? null],
    );
  }
  return storeVerdict(db, x);
}

/** The verdict from the checks as they stand (an overruled check counts with the reviewer's verdict). */
export async function storeVerdict(db: Db, x: Pick<ExpenseFacts, "id" | "organisationId">): Promise<Verdict> {
  const r = await db.query<{ verdict: string | null }>(`SELECT verdict FROM policy_check WHERE subject_type = 'expense' AND subject_id = $1 AND organisation_id = $2`, [x.id, x.organisationId]);
  const v = worst(r.rows.map((c) => c.verdict ?? "ok"));
  await db.query(`UPDATE expense SET verdict = $3 WHERE id = $1 AND organisation_id = $2`, [x.id, x.organisationId, v]);
  return v;
}

/** The checks of an expense with their cited passage, for the expense's page (EXP-43). */
export async function checksOf(db: Db, x: Pick<ExpenseFacts, "id" | "organisationId">): Promise<unknown[]> {
  const r = await db.query(
    `SELECT c.id, c.source, c.verdict, c.reason, c.proposal_id AS "proposalId", c.overruled_by AS "overruledBy", c.overrule_reason AS "overruleReason",
       CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'number', p.number, 'text', p.text) END AS passage
     FROM policy_check c LEFT JOIN policy_passage p ON p.id = c.cited_passage_id
     WHERE c.subject_type = 'expense' AND c.subject_id = $1 AND c.organisation_id = $2 ORDER BY c.id`,
    [x.id, x.organisationId],
  );
  return r.rows;
}
