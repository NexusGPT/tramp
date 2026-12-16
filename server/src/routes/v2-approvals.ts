import type { FastifyRequest } from "fastify";
import { registerApprovalsArea } from "../areas/approvals/register.js";
import { bulkApprove, getDeadlineSummary } from "../areas/approvals/usecases/bulk-deadlines.js";
import { approveItem, rejectItem } from "../areas/approvals/usecases/decide.js";
import { changeDelegation, listDelegations, setDelegation } from "../areas/approvals/usecases/delegations.js";
import { getApprovalFlow, listApprovals } from "../areas/approvals/usecases/inbox.js";
import { createApprovalBlock, createMatrix, listApprovalBlocks, listMatrices, proposeMatrix, publishBlock, setBlockDraft, updateMatrix } from "../areas/approvals/usecases/library.js";
import { clearLimit, importLimits, listLimits, listOwners, setLimit, setOwners } from "../areas/approvals/usecases/limits-owners.js";
import { answerOutsideStep, outsideDocumentMissing, overruleAi, setOutsideStatus } from "../areas/approvals/usecases/outside.js";
import { copyPolicy, createPolicy, getPolicy, listPolicies } from "../areas/approvals/usecases/policies.js";
import { suggestSimplerPolicy, testPolicy } from "../areas/approvals/usecases/policy-tools.js";
import { getApprovalSettings, updateApprovalSettings } from "../areas/approvals/usecases/settings.js";
import { addApprovalStep, answerForm, pickApprover, remindApprovers } from "../areas/approvals/usecases/tasks.js";
import { listPolicyVersions, publishPolicy, reviewPolicyChange, saveDraft } from "../areas/approvals/usecases/versions.js";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";

/**
 * Route file of lane svc-approvals: every route of contracts/src/v2/route-table.ts whose file is "v2-approvals"
 * (approvals.md section 6). Thin: one use case per route. The core has checked the session, the scope of every path
 * id (resolvers in areas/approvals/register.ts) and the route's action before a handler runs. A route whose store
 * has no table answers 501 not_built naming it (outside documents). The registrar sets each route's success status.
 */
const id = (q: FastifyRequest, name: string) => String((q.params as Record<string, unknown>)[name]);

export default function routes(r: RouteRegistrar): void {
  registerApprovalsArea({ env: r.env, ports: r.ports, db: r.db ?? null });
  r.serve("GET /v1/approval-blocks", async (q) => listApprovalBlocks(ctxOf(q)));
  r.serve("POST /v1/approval-blocks", async (q) => createApprovalBlock(ctxOf(q), q.body));
  r.serve("DELETE /v1/approval-blocks/publish", async (q) => publishBlock(ctxOf(q), q.body, false));
  r.serve("POST /v1/approval-blocks/publish", async (q) => publishBlock(ctxOf(q), q.body, true));
  r.serve("PUT /v1/approval-blocks/{blockId}/draft", async (q) => setBlockDraft(ctxOf(q), id(q, "blockId"), q.body));
  r.serve("GET /v1/approval-limits", async (q) => listLimits(ctxOf(q)));
  r.serve("POST /v1/approval-limits/import", async (q) => importLimits(ctxOf(q), q.body));
  r.serve("DELETE /v1/approval-limits/{groupId}", async (q) => clearLimit(ctxOf(q), id(q, "groupId")));
  r.serve("PUT /v1/approval-limits/{groupId}", async (q) => setLimit(ctxOf(q), id(q, "groupId"), q.body));
  r.serve("GET /v1/approval-matrices", async (q) => listMatrices(ctxOf(q)));
  r.serve("POST /v1/approval-matrices", async (q) => createMatrix(ctxOf(q), q.body));
  r.serve("POST /v1/approval-matrices/proposal", async (q) => proposeMatrix(ctxOf(q), q.body));
  r.serve("PATCH /v1/approval-matrices/{matrixId}", async (q) => updateMatrix(ctxOf(q), id(q, "matrixId"), q.body));
  r.serve("GET /v1/approval-policies", async (q) => listPolicies(ctxOf(q), q.query));
  r.serve("POST /v1/approval-policies", async (q) => createPolicy(ctxOf(q), q.body));
  r.serve("GET /v1/approval-policies/{policyId}", async (q) => getPolicy(ctxOf(q), id(q, "policyId")));
  r.serve("POST /v1/approval-policies/{policyId}/copy", async (q) => copyPolicy(ctxOf(q), id(q, "policyId"), q.body));
  r.serve("PUT /v1/approval-policies/{policyId}/draft", async (q) => saveDraft(ctxOf(q), id(q, "policyId"), q.body));
  r.serve("POST /v1/approval-policies/{policyId}/publish", async (q) => publishPolicy(ctxOf(q), id(q, "policyId"), q.body));
  r.serve("POST /v1/approval-policies/{policyId}/simplify", async (q) => suggestSimplerPolicy(ctxOf(q), id(q, "policyId")));
  r.serve("POST /v1/approval-policies/{policyId}/test", async (q) => testPolicy(ctxOf(q), id(q, "policyId"), q.body));
  r.serve("GET /v1/approval-policies/{policyId}/versions", async (q) => listPolicyVersions(ctxOf(q), id(q, "policyId")));
  r.serve("POST /v1/approval-policies/{policyId}/versions/{versionId}/review", async (q) => reviewPolicyChange(ctxOf(q), id(q, "policyId"), id(q, "versionId"), q.body));
  r.serve("GET /v1/approval-settings", async (q) => getApprovalSettings(ctxOf(q)));
  r.serve("PUT /v1/approval-settings", async (q) => updateApprovalSettings(ctxOf(q), q.body));
  r.serve("GET /v1/approvals", async (q) => listApprovals(ctxOf(q), q.query));
  r.serve("POST /v1/approvals/bulk-approve", async (q) => bulkApprove(ctxOf(q), q.body));
  r.serve("GET /v1/approvals/deadlines", async (q) => getDeadlineSummary(ctxOf(q), q.query));
  r.serve("GET /v1/approvals/{flowId}", async (q) => getApprovalFlow(ctxOf(q), id(q, "flowId")));
  r.serve("POST /v1/approvals/{flowId}/ai-overrule", async (q) => overruleAi(ctxOf(q), id(q, "flowId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/approve", async (q) => approveItem(ctxOf(q), id(q, "flowId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/ask-changes", async (q) => rejectItem(ctxOf(q), id(q, "flowId"), q.body, "changes_requested"));
  r.serve("POST /v1/approvals/{flowId}/reject", async (q) => rejectItem(ctxOf(q), id(q, "flowId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/remind", async (q) => remindApprovers(ctxOf(q), id(q, "flowId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/steps", async (q) => addApprovalStep(ctxOf(q), id(q, "flowId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/tasks/{taskId}/choose", async (q) => pickApprover(ctxOf(q), id(q, "flowId"), id(q, "taskId"), q.body, "choose"));
  r.serve("POST /v1/approvals/{flowId}/tasks/{taskId}/documents", async () => outsideDocumentMissing());
  r.serve("POST /v1/approvals/{flowId}/tasks/{taskId}/form", async (q) => answerForm(ctxOf(q), id(q, "flowId"), id(q, "taskId"), q.body));
  r.serve("PATCH /v1/approvals/{flowId}/tasks/{taskId}/outside", async (q) => setOutsideStatus(ctxOf(q), id(q, "flowId"), id(q, "taskId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/tasks/{taskId}/outside", async (q) => answerOutsideStep(ctxOf(q), id(q, "flowId"), id(q, "taskId"), q.body));
  r.serve("POST /v1/approvals/{flowId}/tasks/{taskId}/reassign", async (q) => pickApprover(ctxOf(q), id(q, "flowId"), id(q, "taskId"), q.body, "reassign"));
  r.serve("GET /v1/approver-owners", async (q) => listOwners(ctxOf(q), q.query));
  r.serve("PUT /v1/approver-owners", async (q) => setOwners(ctxOf(q), q.body));
  r.serve("GET /v1/delegations", async (q) => listDelegations(ctxOf(q), q.query));
  r.serve("DELETE /v1/delegations/{delegationId}", async (q) => changeDelegation(ctxOf(q), id(q, "delegationId"), "end"));
  r.serve("POST /v1/delegations/{delegationId}/skip", async (q) => changeDelegation(ctxOf(q), id(q, "delegationId"), "skip"));
  r.serve("POST /v1/delegations/{delegationId}/unskip", async (q) => changeDelegation(ctxOf(q), id(q, "delegationId"), "unskip"));
  r.serve("PUT /v1/people/{personId}/delegation", async (q) => setDelegation(ctxOf(q), id(q, "personId"), q.body));
}
