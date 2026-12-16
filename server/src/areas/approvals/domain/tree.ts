import { z } from "zod";
import { MONEY_SUBJECTS, SEVERAL_MAX, SEVERAL_MIN, STEP_CHECKLIST_MAX_ITEMS, STEP_INSTRUCTIONS_MAX_CHARS } from "./constants.js";

/**
 * The policy tree of approvals.md W4, frozen here (the HR kit's publishPolicy writes the same shape): an ordered list
 * of nodes; each node that applies opens one task at submission (APR-04). A node may carry a condition (APR-17).
 */
const PER = /^per_[0-9a-z]{6,40}$/;
export const Approver = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person"), personId: z.string().regex(PER) }).strict(),
  z.object({ kind: z.literal("role"), role: z.enum(["finance_lead", "member", "admin"]) }).strict(),
  z.object({ kind: z.literal("manager") }).strict(),
  z.object({ kind: z.literal("budget_owner") }).strict(),
  z.object({ kind: z.literal("group"), groupId: z.string().regex(/^pgp_[0-9a-z]{6,40}$/) }).strict(),
]);
export type Approver = z.infer<typeof Approver>;

export const Condition = z
  .object({
    field: z.string().min(1).max(60),
    operator: z.enum(["is", "is_not", "greater", "less", "between", "is_set", "is_not_set"]),
    value: z.unknown().optional(),
  })
  .strict();
export type Condition = z.infer<typeof Condition>;

const common = { id: z.string().min(1).max(80), condition: Condition.optional() };
const overdue = { deadlineDays: z.number().int().min(1).max(365).optional(), onOverdue: z.enum(["nothing", "remind", "escalate"]).optional() };
export const PolicyNode = z.discriminatedUnion("kind", [
  z
    .object({
      ...common, ...overdue,
      kind: z.literal("require_approval"),
      mode: z.enum(["require_all", "require_any", "several"]),
      minCount: z.number().int().min(SEVERAL_MIN).max(SEVERAL_MAX).optional(),
      approvers: z.array(Approver).min(1).max(50),
      timeoutDays: z.number().int().min(1).max(365).optional(),
      onTimeout: z.enum(["approve", "reject", "nothing"]).optional(),
      instructions: z.string().max(STEP_INSTRUCTIONS_MAX_CHARS).optional(),
      checklist: z.array(z.string().min(1).max(200)).max(STEP_CHECKLIST_MAX_ITEMS).optional(),
    })
    .strict(),
  z.object({ ...common, kind: z.literal("ai_clearance"), onPass: z.enum(["approve", "recommend"]) }).strict(),
  z.object({ ...common, ...overdue, kind: z.literal("external"), system: z.string().min(1).max(60), name: z.string().min(1).max(120) }).strict(),
  z.object({ ...common, kind: z.literal("wait"), event: z.string().min(1).max(80) }).strict(),
  z.object({ ...common, kind: z.literal("form"), fields: z.array(z.string().min(1).max(80)).min(1).max(30), approvers: z.array(Approver).min(1).max(50) }).strict(),
  z.object({ ...common, kind: z.literal("version_1_bill_rule") }).strict(),
]);
export type PolicyNode = z.infer<typeof PolicyNode>;
export const PolicyTree = z.object({ nodes: z.array(PolicyNode).max(100) }).strict();
export type PolicyTree = z.infer<typeof PolicyTree>;

export interface TreeProblem {
  path: string;
  problem: string;
}

/**
 * Every problem of a tree for one subject type, each naming its node id: shape errors, duplicate ids, a `several`
 * step without its count, and rule 11 (a money subject never closes without a person: no AI clearance and no
 * timeout may approve it). Empty: the tree may be saved and published.
 */
export function treeProblems(raw: unknown, subjectType: string): TreeProblem[] {
  const parsed = PolicyTree.safeParse(raw);
  const rawNodes = (raw as { nodes?: Array<{ id?: unknown }> } | null)?.nodes ?? [];
  const idAt = (i: number) => String(rawNodes[i]?.id ?? `#${i + 1}`);
  if (!parsed.success) {
    return parsed.error.issues.map((e) => {
      const i = e.path[1];
      const where = typeof i === "number" ? `node '${idAt(i)}': ` : "";
      return { path: `/body/tree/${e.path.join("/")}`, problem: `${where}${e.message}` };
    });
  }
  const out: TreeProblem[] = [];
  const seen = new Set<string>();
  parsed.data.nodes.forEach((n, i) => {
    const at = { path: `/body/tree/nodes/${i}` };
    if (seen.has(n.id)) out.push({ ...at, problem: `node '${n.id}': two nodes share this id` });
    seen.add(n.id);
    if (n.kind === "require_approval" && n.mode === "several" && n.minCount === undefined) out.push({ ...at, problem: `node '${n.id}': a 'several' step names how many (${SEVERAL_MIN} to ${SEVERAL_MAX})` });
    if (n.kind === "version_1_bill_rule" && subjectType !== "bill") out.push({ ...at, problem: `node '${n.id}': version 1's rule is for bills only` });
    if (!MONEY_SUBJECTS.has(subjectType)) return;
    if (n.kind === "ai_clearance" && n.onPass === "approve") out.push({ ...at, problem: `node '${n.id}': an AI clearance may not approve a ${subjectType} (rule 11: a person approves money)` });
    if (n.kind === "require_approval" && n.onTimeout === "approve") out.push({ ...at, problem: `node '${n.id}': a timeout may not approve a ${subjectType} (rule 11: a person approves money)` });
  });
  return out;
}

/**
 * The seed's first tree form (seed/data/v2/approvals.ts, before this part froze `nodes`): `{ steps: [{ position,
 * approver: { person } | "manager" | { budgetOwnerOf }, when?: { amountFrom } }] }`. Read as nodes; a bill's tree in
 * that form is version 1's rule written with its people (the seeded Delvaux flow) and runs version 1's chain.
 */
type LegacyStep = { approver?: unknown; when?: { amountFrom?: { cents?: number } } };
export function isLegacyTree(raw: unknown): boolean {
  return raw !== null && typeof raw === "object" && Array.isArray((raw as { steps?: unknown }).steps) && !Array.isArray((raw as { nodes?: unknown }).nodes);
}
function legacyApprover(a: unknown): Approver {
  if (a === "manager") return { kind: "manager" };
  if (a !== null && typeof a === "object" && "person" in a) return { kind: "person", personId: String((a as { person: unknown }).person) };
  return { kind: "budget_owner" };
}
/** The nodes of a stored tree, in either form. A tree in neither form has no node (it opens no task). */
export function nodesOf(raw: unknown): PolicyNode[] {
  const parsed = PolicyTree.safeParse(raw);
  if (parsed.success) return parsed.data.nodes;
  if (!isLegacyTree(raw)) return [];
  return ((raw as { steps: LegacyStep[] }).steps).map((s, i) => {
    const from = s.when?.amountFrom?.cents;
    return { id: `step-${i + 1}`, kind: "require_approval", mode: "require_any", approvers: [legacyApprover(s.approver)], ...(typeof from === "number" ? { condition: { field: "amount", operator: "between", value: [from, null] } } : {}) } as PolicyNode;
  });
}
