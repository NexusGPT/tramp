import type pg from "pg";
import { ApiFailure } from "../../ports/index.js";
import { asStore, newV2Id, requireStore, sqlOf } from "./db.js";
import type { CreateTargetBody } from "./export-inputs.js";

/**
 * Export targets (REP-19; section 5 `export_target`, prefix xtg_). The secret is SEALED before it is stored and never
 * returned: only its last 4 characters (security-roles.md SEC-64, the stored-secret rule). A target is tested BEFORE it
 * is saved: a wrong SFTP password fails "Test connection" and nothing is written (REP-19's check).
 * Two ports, one method each, so the use case holds no I/O of its own:
 */
export interface TargetTester {
  /** Connects with the given settings; ok, or the reason in words (with the host key it saw, for SFTP). */
  execute(target: CreateTargetBody): Promise<{ ok: true; hostKeySha256: string | null } | { ok: false; reason: string }>;
}
export interface SecretSealer {
  /** Seals a secret for storage (security-roles.md SEC-64); the sealed text never leaves the service. */
  execute(plain: string): Promise<string>;
}

/** This build has neither an SSH or S3 client nor the stored-secret seam: both answer 501 naming the gap (handoff). */
export const MISSING_TESTER: TargetTester = {
  execute: async () => {
    throw new ApiFailure("not_built", "no SFTP or S3 client in this build: the export uploader needs an SSH client dependency (core seam, svc-reports handoff)");
  },
};
export const MISSING_SEALER: SecretSealer = {
  execute: async () => {
    throw new ApiFailure("not_built", "the stored-secret seam of security-roles.md SEC-64 is not built yet (svc-security-roles)");
  },
};

export interface TargetView {
  id: string;
  kind: "sftp" | "bucket";
  name: string;
  host: string | null;
  port: number | null;
  userName: string | null;
  folder: string | null;
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  prefix: string | null;
  /** The last 4 characters of the secret; the secret itself is never returned (section 9). */
  secretLast4: string;
  state: "ok" | "failing" | "untested";
  lastTestedAt: string | null;
  lastTestResult: string | null;
}

/** Tests, then seals and stores; a failed test writes nothing and answers upstream_down with the reason. */
export async function saveTarget(deps: { pool: pg.Pool; tester: TargetTester; sealer: SecretSealer }, input: { organisationId: string; body: CreateTargetBody; now: string }): Promise<TargetView> {
  await requireStore(deps.pool, "export_target");
  const tested = await deps.tester.execute(input.body);
  if (!tested.ok) throw new ApiFailure("upstream_down", `Test connection failed: ${tested.reason}`);
  const sealed = await deps.sealer.execute(input.body.secret);
  const b = input.body;
  const view: TargetView = {
    id: newV2Id("xtg"),
    kind: b.kind,
    name: b.name,
    host: b.kind === "sftp" ? b.host : null,
    port: b.kind === "sftp" ? b.port : null,
    userName: b.kind === "sftp" ? b.userName : null,
    folder: b.kind === "sftp" ? b.folder : null,
    endpoint: b.kind === "bucket" ? b.endpoint : null,
    region: b.kind === "bucket" ? b.region : null,
    bucket: b.kind === "bucket" ? b.bucket : null,
    prefix: b.kind === "bucket" ? b.prefix : null,
    secretLast4: b.secret.slice(-4),
    state: "ok",
    lastTestedAt: input.now,
    lastTestResult: "ok",
  };
  await asStore("export_target", () => sqlOf(deps.pool)(
    `INSERT INTO export_target (id, organisation_id, kind, name, host, port, user_name, folder, endpoint, region, bucket, prefix, secret, secret_last4, host_key_sha256, state, last_tested_at, last_test_result)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::timestamptz, $18)`,
    [view.id, input.organisationId, view.kind, view.name, view.host, view.port, view.userName, view.folder, view.endpoint, view.region, view.bucket, view.prefix, sealed, view.secretLast4, tested.hostKeySha256, view.state, view.lastTestedAt, view.lastTestResult],
  ));
  return view;
}

/** The targets of an organisation, without the secret column (it is never selected). */
export async function listTargets(pool: pg.Pool, organisationId: string): Promise<TargetView[]> {
  await requireStore(pool, "export_target");
  const rows = await asStore("export_target", () => sqlOf(pool)<Record<string, unknown>>(
    `SELECT id, kind, name, host, port, user_name, folder, endpoint, region, bucket, prefix, secret_last4, state, last_tested_at, last_test_result FROM export_target WHERE organisation_id = $1 ORDER BY name, id`,
    [organisationId],
  ));
  return rows.map((r) => ({
    id: String(r.id), kind: r.kind as TargetView["kind"], name: String(r.name), host: (r.host as string | null) ?? null, port: r.port === null ? null : Number(r.port),
    userName: (r.user_name as string | null) ?? null, folder: (r.folder as string | null) ?? null, endpoint: (r.endpoint as string | null) ?? null,
    region: (r.region as string | null) ?? null, bucket: (r.bucket as string | null) ?? null, prefix: (r.prefix as string | null) ?? null,
    secretLast4: String(r.secret_last4 ?? ""), state: r.state as TargetView["state"],
    lastTestedAt: r.last_tested_at instanceof Date ? r.last_tested_at.toISOString() : null, lastTestResult: (r.last_test_result as string | null) ?? null,
  }));
}
