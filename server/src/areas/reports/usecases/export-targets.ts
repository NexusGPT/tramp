import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStore } from "../db.js";
import { CreateTargetBody } from "../export-inputs.js";
import { parseInput } from "../inputs.js";
import { listTargets, MISSING_SEALER, MISSING_TESTER, saveTarget } from "../targets.js";
import type { SecretSealer, TargetTester, TargetView } from "../targets.js";
import { callOf } from "./context.js";

/** The ports of the export targets, swapped by a test; this build wires the missing ones (501 naming the gap). */
export const targetPorts: { tester: TargetTester; sealer: SecretSealer } = { tester: MISSING_TESTER, sealer: MISSING_SEALER };

/** GET /v1/export-targets (listExportTargets): never a password, private key or secret field (section 9). */
export async function listExportTargets(ctx: UseCaseContext): Promise<{ targets: TargetView[] }> {
  const c = callOf(ctx);
  return { targets: await listTargets(c.pool, c.session.organisationId) };
}

/** POST /v1/export-targets (createExportTarget, REP-19): tested before it is saved; the answer carries no secret. */
export async function createExportTarget(ctx: UseCaseContext, body: unknown): Promise<TargetView> {
  const c = callOf(ctx);
  const input = parseInput(CreateTargetBody, body, "body");
  return saveTarget({ pool: c.pool, ...targetPorts }, { organisationId: c.session.organisationId, body: input, now: c.now });
}

/**
 * POST /v1/export-targets/{targetId}/test (testExportTarget): tests a saved target again. It needs the sealed secret
 * opened, which the stored-secret seam does; this build has none yet (501 naming it).
 */
export async function testExportTarget(ctx: UseCaseContext, targetId: string): Promise<never> {
  const c = callOf(ctx);
  await requireStore(c.pool, "export_target");
  const found = await c.sql<{ id: string }>(`SELECT id FROM export_target WHERE id = $1 AND organisation_id = $2`, [targetId, c.session.organisationId]);
  if (found.length === 0) throw notFound();
  throw new ApiFailure("not_built", "testing a saved target opens its sealed secret: the stored-secret seam (security-roles.md SEC-64) is not built yet");
}

/** DELETE /v1/export-targets/{targetId} (deleteExportTarget): refused while an export still sends to it. */
export async function deleteExportTarget(ctx: UseCaseContext, targetId: string): Promise<{ id: string }> {
  const c = callOf(ctx);
  await requireStore(c.pool, "export_target");
  const found = await c.sql<{ id: string }>(`SELECT id FROM export_target WHERE id = $1 AND organisation_id = $2`, [targetId, c.session.organisationId]);
  if (found.length === 0) throw notFound();
  await requireStore(c.pool, "scheduled_export");
  const used = await c.sql<{ id: string }>(`SELECT id FROM scheduled_export WHERE export_target_id = $1 AND organisation_id = $2 LIMIT 1`, [targetId, c.session.organisationId]);
  if (used.length > 0) throw new ApiFailure("conflict", "an export still sends to this target: change or delete that export first");
  await c.sql(`DELETE FROM export_target WHERE id = $1 AND organisation_id = $2`, [targetId, c.session.organisationId]);
  return { id: targetId };
}
