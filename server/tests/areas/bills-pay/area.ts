import { existsSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import type { Rig, RigOptions } from "../../high-risk/rig.js";
import { RIG_TIMEOUT_MS, SERVER_DIR, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";

/**
 * The rig of the bill-pay area tests: the real service on its own seeded scratch database, migrated with every
 * migration of the repository (tests/high-risk/rig.ts), plus a recording bank: the bank is an outside service, never
 * called by a test; this one answers a bank link and keeps every field it was given (requested date, Instant), which
 * the rig's counting bank does not keep.
 */

export interface BankSeen {
  idempotencyKey: string;
  toIban: string;
  amount: { cents: number; currency: string };
  requestedDate?: string | null;
  instant?: boolean;
}

/**
 * How the recording bank answers the next calls: "answer" (a bank link), "refuse", or "silent" (it throws: no answer).
 * `delayMs` slows each call (two taps at once); `afterAnswer` runs once the bank has answered and before tramp records
 * the answer (a store that fails after the bank answered).
 */
export interface BankControl {
  mode: "answer" | "refuse" | "silent";
  delayMs: number;
  afterAnswer: (() => void) | null;
}

export interface AreaRig extends Rig {
  seen: BankSeen[];
  bank: BankControl;
}

export async function startAreaRig(name: string, opts: Partial<RigOptions> = {}): Promise<AreaRig> {
  const rig = await startRig({ name, seed: true, ...opts });
  const seen: BankSeen[] = [];
  const bank: BankControl = { mode: "answer", delayMs: 0, afterAnswer: null };
  rig.ports.bank = {
    describe: () => ({ state: "fake" as const, note: "the area test's recording bank" }),
    listMovements: async () => [],
    balance: async () => null,
    createPayment: async (input) => {
      seen.push({ ...(input as BankSeen) });
      if (bank.delayMs > 0) await new Promise((r) => setTimeout(r, bank.delayMs));
      if (bank.mode === "silent") throw new Error("the bank did not answer (test)");
      const answer =
        bank.mode === "refuse"
          ? { kind: "refused" as const, why: "refused by the test bank" }
          : { kind: "bank_link" as const, url: `https://bank.test/approve/${input.idempotencyKey}`, bankPaymentId: `bp_${input.idempotencyKey}` };
      bank.afterAnswer?.();
      return answer;
    },
  } satisfies Rig["ports"]["bank"];
  return Object.assign(rig, { seen, bank });
}

/** Bank calls that paid this IBAN (spaces ignored), in call order. */
export function callsTo(rig: AreaRig, iban: string): BankSeen[] {
  const n = iban.replace(/\s+/g, "");
  return rig.seen.filter((c) => c.toIban.replace(/\s+/g, "") === n);
}

/** One row of bill-pay.md section 3, run on its own rig; skipped while a route file it needs is absent (TRAMP_HR_V2=red runs it). */
export function row(rowId: string, check: string, needsFiles: string[], body: (rig: AreaRig) => Promise<void>, opts: Partial<RigOptions> = {}): void {
  const missing = needsFiles.filter((f) => !existsSync(join(SERVER_DIR, "src", "routes", `${f}.ts`)));
  const title = `${rowId}: ${check}`;
  if (missing.length > 0 && process.env.TRAMP_HR_V2 !== "red") {
    it.skip(`${title} (waits for ${missing.map((f) => `server/src/routes/${f}.ts`).join(", ")})`, () => {});
    return;
  }
  it(title, { timeout: RIG_TIMEOUT_MS + TEST_TIMEOUT_MS }, async () => {
    const rig = await startAreaRig(rowId.toLowerCase().replace(/[^a-z0-9]/g, ""), opts);
    try {
      await body(rig);
    } finally {
      await rig.close();
    }
  });
}

/** A published payment_release policy for one entity, as the approvals part stores it (approval_policy + its version). */
export function publishReleasePolicyRow(rig: Rig, input: { organisationId: string; entityId: string; personId: string }): void {
  rig.sql(
    `INSERT INTO approval_policy (id, organisation_id, purpose, entity_id, subject_type, name, current_version_id, is_default, created_by)
     VALUES ('apol_billpay51', '${input.organisationId}', 'entity', '${input.entityId}', 'payment_release', 'Release', NULL, false, '${input.personId}');
     INSERT INTO approval_policy_version (id, organisation_id, policy_id, number, tree, state, written_by, published_at)
     VALUES ('apv_billpay51', '${input.organisationId}', 'apol_billpay51', 1, '{"nodes":[]}', 'published', '${input.personId}', '2026-11-17T09:00:00+01:00');
     UPDATE approval_policy SET current_version_id = 'apv_billpay51' WHERE id = 'apol_billpay51';`,
  );
}
