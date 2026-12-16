import type pg from "pg";
import { areaPort } from "../../../ports/v2/index.js";
import type { PersonRow } from "../stores/people.js";

/** The approvals part's optional hand-over (ports/v2 area-ports.ts `approvals.handOver`), or null while none is registered. */
function approvalsHandOver(): NonNullable<ReturnType<typeof areaPort<"approvals">>["handOver"]> | null {
  try {
    const approvals = areaPort("approvals");
    return approvals.handOver === undefined ? null : approvals.handOver.bind(approvals);
  } catch {
    // areaPort answers not_built while no part registered "approvals": the hand-over is optional until then.
    return null;
  }
}

/**
 * deactivatePeople's hand-over (R9): each deactivated person's open approval tasks go to `handOver`: a person id, or
 * `manager` = that person's own manager (reports_to), else nobody (null). Runs inside the deactivation's transaction
 * (`tx`), so a refused hand-over leaves everyone as they were.
 */
export async function handOverApprovals(client: pg.PoolClient, organisationId: string, people: PersonRow[], handOver: string): Promise<void> {
  const port = approvalsHandOver();
  if (port === null) return;
  for (const p of people) {
    const toPersonId = handOver === "manager" ? p.reportsTo : handOver;
    await port({ organisationId, fromPersonId: p.id, toPersonId: toPersonId ?? null, tx: client });
  }
}
