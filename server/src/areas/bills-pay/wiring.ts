import type { CoreDatabase } from "../../core/index.js";
import type { ApprovalDecidedState, ApprovalSubject, Ports, ScopeResolver } from "../../ports/index.js";
import { registerApprovalSubject, registerScopeResolver } from "../../ports/index.js";
import { RELEASE_SUBJECT } from "./constants.js";
import { onReleaseDecided, releaseAfterDecision } from "./usecases/release.js";

/**
 * What this part plugs into the core when its route file loads: the scope of its three path ids and the payment
 * release subject of the approvals part. Both registries are per process: each is registered once; the release
 * handler reads the ports of the latest app built in this process at decision time.
 */
const q = (db: unknown) => (db as CoreDatabase).pool;
const RESOLVERS: Array<{ param: string; prefixes: string[]; resolver: ScopeResolver }> = [
  {
    param: "orderId",
    prefixes: ["po"],
    resolver: async ({ id, session, db }) => ((await q(db).query("SELECT 1 FROM payment_order WHERE id = $1 AND entity_id = ANY($2::text[])", [id, session.entityIds])).rowCount ?? 0) > 0,
  },
  {
    param: "creditId",
    prefixes: ["scn"],
    resolver: async ({ id, session, db }) => ((await q(db).query("SELECT 1 FROM supplier_credit WHERE id = $1 AND organisation_id = $2", [id, session.organisationId])).rowCount ?? 0) > 0,
  },
  {
    // payment_batch holds bill runs and pay-back batches alike (pbt_): this one resolver answers both kinds
    param: "batchId",
    prefixes: ["pbt"],
    resolver: async ({ id, session, db }) =>
      ((await q(db).query("SELECT 1 FROM payment_batch WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])", [id, session.organisationId, session.entityIds])).rowCount ?? 0) > 0,
  },
];

let current: { ports: Ports; db: CoreDatabase | null } | null = null;
let wired = false;

/** The service's one database the release writes on (the route file's `r.db`, closed with the service); for tests. */
export function releaseDatabaseOf(): CoreDatabase | null {
  return current?.db ?? null;
}

/** Called by the route file, once per app built, with the service's own database (one pool per service, closed with it). */
export function wireBillsPay(ports: Ports, db: CoreDatabase | null): void {
  current = { ports, db };
  if (wired) return;
  wired = true;
  for (const r of RESOLVERS) registerScopeResolver(r.param, r.resolver, { prefixes: r.prefixes });
  wireReleaseApprovals();
}

/**
 * THE one place this part registers with the approvals part: subject type "payment_release" (subject id = the po_
 * id), with two steps (svc-approvals' after-commit.ts):
 * - onDecided, inside the decision's transaction: database writes only. A rejection or "changes requested" cancels the
 *   waiting order; an approval releases it (onReleaseDecided). No bank call: the decision may still roll back.
 * - onCommitted, svc-approvals' after-commit step, once the decision HAS committed: an approved order goes to the bank
 *   (releaseAfterDecision), deduped on the decisionKey (the due row's id). The bank's idempotency key stays the payment
 *   order id. A failure is thrown: svc-approvals keeps the decision and its job tries the step again.
 */
export function wireReleaseApprovals(): void {
  const deps = () => {
    const rt = current;
    if (rt === null || rt.db === null) throw new Error("bills-pay: no service database to release a payment order on");
    return { db: rt.db, ports: rt.ports, log: (line: string) => console.error(line) };
  };
  const handler: ApprovalSubject & { onCommitted(input: { subjectId: string; flowState: ApprovalDecidedState; round: number; decisionKey: string }): Promise<void> } = {
    onDecided: async ({ subjectId, flowState, db }) => {
      const d = deps();
      await onReleaseDecided(d, { subjectId, flowState, db }, d.ports.clock.today());
    },
    onCommitted: async ({ subjectId, flowState, decisionKey }) => {
      if (flowState !== "approved") return;
      const d = deps();
      await releaseAfterDecision(d, { orderId: subjectId, decisionKey }, d.ports.clock.today());
    },
  };
  registerApprovalSubject(RELEASE_SUBJECT, handler);
}
