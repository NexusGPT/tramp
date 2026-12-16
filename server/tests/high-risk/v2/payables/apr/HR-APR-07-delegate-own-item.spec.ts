/**
 * HR-APR-07, docs/spec/approvals.md section 9: "A delegate approves their own item":
 * "Marc delegates to Camille; Camille's own pay-back waits on Marc; Camille's approve answers `not_allowed`."
 * Rule 13 (approvals.md section 7) refuses a delegate whose scope does not cover the delegator's, so Camille (Aurore
 * only) cannot be Marc's delegate; the same promise is tested with Nora, a second finance lead with the whole
 * organisation (ruled 16 Dec 2026).
 *
 * Red on the stubs: setDelegation answers 501 not_built.
 * Fails on a built service if: a delegation lets the delegate approve an item they created.
 * Positive control: Marc approves it.
 */
import { approveItem, call, done, flowOf, flowTasks, hr, payBack, person, refused, SEED, signInMarc } from "../kit.js";

hr("HR-APR-07", "approvals.md", "A delegate approves their own item", ["setDelegation", "createPayBack", "listApprovals", "getApprovalFlow", "approveItem"], async (rig) => {
  const marc = await signInMarc(rig);
  const nora = await person(rig, marc, "Nora Delcourt", "finance_lead", "organisation");
  done(await call(rig, marc, "setDelegation", { params: { personId: marc.personId }, body: { delegateId: nora.personId, startsOn: "2026-11-17", endsOn: "2026-11-30", followCalendar: false } }), "setDelegation", "Marc delegates to Nora");
  const pb = await payBack(rig, nora, SEED.aurore, 8420, "Taxi to the bank");
  const flowId = await flowOf(rig, marc, pb);
  const { tasks } = await flowTasks(rig, marc, flowId);
  refused(await approveItem(rig, nora, flowId, tasks[0]!), "not_allowed", "Nora, as Marc's delegate, approves her own pay-back");
  done(await approveItem(rig, marc, flowId, tasks[0]!), "approveItem", "control: Marc approves it");
});
