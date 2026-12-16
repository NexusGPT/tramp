import type { V2 } from "@tramp/contracts";
import { areaId } from "../domain/constants.js";
import { defaultName, STARTS, typeDefault } from "../domain/defaults.js";
import type { Q } from "../domain/subjects.js";

/** approval_policy and approval_policy_version (0003), read and written with the organisation in every query. */
export type Policy = V2.ApprovalPolicy;
export interface PolicyVersion {
  id: string;
  organisationId: string;
  policyId: string;
  number: number;
  tree: unknown;
  state: "draft" | "waiting_review" | "published" | "replaced" | "refused";
  writtenBy: string;
  publishedAt: string | null;
  reviewedBy: string | null;
  changeNote: string | null;
}
const iso = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
const P_COLS = `id, organisation_id, purpose, entity_id, subject_type, name, current_version_id, is_default, created_by`;
const pOf = (r: Record<string, unknown>): Policy => ({
  id: String(r.id), organisationId: String(r.organisation_id), purpose: r.purpose as Policy["purpose"], entityId: (r.entity_id as string | null) ?? null,
  subjectType: String(r.subject_type), name: String(r.name), currentVersionId: (r.current_version_id as string | null) ?? null, isDefault: r.is_default === true, createdBy: String(r.created_by),
});
const V_COLS = `id, organisation_id, policy_id, number::int AS number, tree, state, written_by, published_at, reviewed_by, change_note`;
const vOf = (r: Record<string, unknown>): PolicyVersion => ({
  id: String(r.id), organisationId: String(r.organisation_id), policyId: String(r.policy_id), number: Number(r.number), tree: r.tree, state: r.state as PolicyVersion["state"],
  writtenBy: String(r.written_by), publishedAt: iso(r.published_at), reviewedBy: (r.reviewed_by as string | null) ?? null, changeNote: (r.change_note as string | null) ?? null,
});

export async function policyById(db: Q, org: string, policyId: string, lock = false): Promise<Policy | null> {
  const r = await db.query(`SELECT ${P_COLS} FROM approval_policy WHERE id = $1 AND organisation_id = $2${lock ? " FOR UPDATE" : ""}`, [policyId, org]);
  return r.rows[0] ? pOf(r.rows[0]) : null;
}
/** The entity's own policy of a subject type (APR-01: one per entity and subject type). */
export async function entityPolicy(db: Q, org: string, entityId: string, subjectType: string): Promise<Policy | null> {
  const r = await db.query(`SELECT ${P_COLS} FROM approval_policy WHERE organisation_id = $1 AND purpose = 'entity' AND entity_id = $2 AND subject_type = $3 AND NOT is_default ORDER BY id LIMIT 1`, [org, entityId, subjectType]);
  return r.rows[0] ? pOf(r.rows[0]) : null;
}
export async function policiesOf(db: Q, org: string, entityIds: readonly string[]): Promise<Policy[]> {
  const r = await db.query(`SELECT ${P_COLS} FROM approval_policy WHERE organisation_id = $1 AND (entity_id IS NULL OR entity_id = ANY($2::text[])) ORDER BY subject_type, name, id`, [org, entityIds]);
  return r.rows.map(pOf);
}
export async function insertPolicy(db: Q, p: Policy): Promise<void> {
  await db.query(`INSERT INTO approval_policy (${P_COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [p.id, p.organisationId, p.purpose, p.entityId, p.subjectType, p.name, p.currentVersionId, p.isDefault, p.createdBy]);
}
export async function setCurrentVersion(db: Q, policyId: string, versionId: string): Promise<void> {
  await db.query(`UPDATE approval_policy SET current_version_id = $2 WHERE id = $1`, [policyId, versionId]);
}

export async function versionsOf(db: Q, org: string, policyId: string): Promise<PolicyVersion[]> {
  const r = await db.query(`SELECT ${V_COLS} FROM approval_policy_version WHERE organisation_id = $1 AND policy_id = $2 ORDER BY number, id`, [org, policyId]);
  return r.rows.map(vOf);
}
export async function versionById(db: Q, org: string, versionId: string): Promise<PolicyVersion | null> {
  const r = await db.query(`SELECT ${V_COLS} FROM approval_policy_version WHERE id = $1 AND organisation_id = $2`, [versionId, org]);
  return r.rows[0] ? vOf(r.rows[0]) : null;
}
export async function insertVersion(db: Q, v: PolicyVersion): Promise<void> {
  await db.query(`INSERT INTO approval_policy_version (id, organisation_id, policy_id, number, tree, state, written_by, published_at, reviewed_by, change_note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [
    v.id, v.organisationId, v.policyId, v.number, JSON.stringify(v.tree), v.state, v.writtenBy, v.publishedAt, v.reviewedBy, v.changeNote,
  ]);
}
export async function setVersion(db: Q, versionId: string, patch: { state?: PolicyVersion["state"]; tree?: unknown; publishedAt?: string; reviewedBy?: string; changeNote?: string | null }): Promise<void> {
  await db.query(
    `UPDATE approval_policy_version SET state = coalesce($2, state), tree = coalesce($3::jsonb, tree), published_at = coalesce($4::timestamptz, published_at),
       reviewed_by = coalesce($5, reviewed_by), change_note = CASE WHEN $6::boolean THEN $7 ELSE change_note END WHERE id = $1`,
    [versionId, patch.state ?? null, patch.tree === undefined ? null : JSON.stringify(patch.tree), patch.publishedAt ?? null, patch.reviewedBy ?? null, patch.changeNote !== undefined, patch.changeNote ?? null],
  );
}

/** The version of the entity's policy that was in force at `at` (rule 9: a flow keeps the version it started with). */
export async function versionInForce(db: Q, org: string, entityId: string, subjectType: string, at: string): Promise<PolicyVersion | null> {
  const r = await db.query(
    `SELECT v.id, v.organisation_id, v.policy_id, v.number::int AS number, v.tree, v.state, v.written_by, v.published_at, v.reviewed_by, v.change_note FROM approval_policy_version v JOIN approval_policy p ON p.id = v.policy_id
     WHERE p.organisation_id = $1 AND p.purpose = 'entity' AND p.entity_id = $2 AND p.subject_type = $3 AND NOT p.is_default
       AND v.state IN ('published', 'replaced') AND v.published_at <= $4::timestamptz ORDER BY v.published_at DESC, v.number DESC LIMIT 1`,
    [org, entityId, subjectType, at],
  );
  return r.rows[0] ? vOf(r.rows[0]) : null;
}

/** The built-in default of a subject type for the organisation (rule 16, last step), created on first use. */
export async function defaultVersion(db: Q, org: string, subjectType: string, createdBy: string): Promise<PolicyVersion> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`approval-default:${org}:${subjectType}`]);
  const found = await db.query(
    `SELECT v.id FROM approval_policy p JOIN approval_policy_version v ON v.id = p.current_version_id
     WHERE p.organisation_id = $1 AND p.is_default AND p.purpose = 'named' AND p.entity_id IS NULL AND p.subject_type = $2 LIMIT 1`,
    [org, subjectType],
  );
  const id = found.rows[0]?.id as string | undefined;
  if (id !== undefined) return (await versionById(db, org, id)) as PolicyVersion;
  const policy: Policy = { id: areaId("policy"), organisationId: org, purpose: "named", entityId: null, subjectType, name: defaultName(subjectType), currentVersionId: null, isDefault: true, createdBy };
  const version: PolicyVersion = { id: areaId("version"), organisationId: org, policyId: policy.id, number: 1, tree: STARTS[typeDefault(subjectType)], state: "published", writtenBy: createdBy, publishedAt: new Date(0).toISOString(), reviewedBy: null, changeNote: "built-in default" };
  await insertPolicy(db, policy);
  await insertVersion(db, version);
  await setCurrentVersion(db, policy.id, version.id);
  return version;
}
