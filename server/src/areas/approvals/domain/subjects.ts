import type { V2 } from "@tramp/contracts";
import type pg from "pg";

/**
 * The subject-type registry of APR-02: an area's builder declares how the approval engine reads one subject type.
 * `load` reads one subject of the organisation (null: none); the readers name its entity, amount, requester and
 * creator (rule 1 removes those two from every task); `conditionFields` are the fields a condition may test (APR-17);
 * `restartFields` reset every approval when they change (rule 9); `money` marks a rule-11 subject.
 */
/** A pool or a transaction client: anything that runs one query. */
export type Q = Pick<pg.Pool | pg.PoolClient, "query">;
export interface SubjectRow {
  id: string;
  entityId: string;
  amount: V2.Money | null;
  requesterId: string;
  creatorId: string;
  fields: Record<string, unknown>;
}
export interface SubjectTypeDeclaration {
  type: string;
  money: boolean;
  conditionFields: readonly string[];
  restartFields: readonly string[];
  triggers: ReadonlyArray<"submitted" | "changed">;
  load(db: Q, input: { organisationId: string; subjectId: string }): Promise<SubjectRow | null>;
  entity(row: SubjectRow): string;
  amount(row: SubjectRow): V2.Money | null;
  requester(row: SubjectRow): string;
  creator(row: SubjectRow): string;
  limit?(row: SubjectRow): string | null;
  program?(row: SubjectRow): string | null;
  /** The card of the subject in the inbox and on the approve screen. */
  summary(row: SubjectRow): string;
  /** What happens on approved and rejected, in the user's words (shown on the policy screen). */
  onApproved: string;
  onRejected: string;
}

const REQUIRED = ["type", "load", "entity", "amount", "requester", "creator", "summary", "triggers", "onApproved", "onRejected"] as const;
const types = new Map<string, SubjectTypeDeclaration>();

/** Registers a subject type; a declaration missing a required part is refused with the type's name (APR-02). */
export function registerSubjectType(d: SubjectTypeDeclaration): () => void {
  const name = typeof d.type === "string" && d.type !== "" ? d.type : "(no type name)";
  const missing = REQUIRED.filter((k) => d[k] === undefined || d[k] === null);
  if (missing.length > 0) throw new Error(`the approval subject type '${name}' does not declare: ${missing.join(", ")}`);
  if (types.has(d.type)) throw new Error(`the approval subject type '${d.type}' is already registered`);
  types.set(d.type, d);
  return () => {
    if (types.get(d.type) === d) types.delete(d.type);
  };
}
export function subjectTypeOf(type: string): SubjectTypeDeclaration | undefined {
  return types.get(type);
}
export function subjectTypes(): string[] {
  return [...types.keys()].sort();
}
