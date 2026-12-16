import type { RouteRegistrar } from "../../../ports/index.js";
import { createDone, createUpload } from "../usecases/contract-uploads.js";
import { createContract } from "../usecases/create-contract.js";
import { deleteContract } from "../usecases/delete-contract.js";
import { editContract } from "../usecases/edit-contract.js";
import { getContract } from "../usecases/get-contract.js";
import { linkContract } from "../usecases/link-contract.js";
import { listContracts } from "../usecases/list-contracts.js";
import { mergeContracts } from "../usecases/merge-contracts.js";
import { readContract } from "../usecases/read-contract.js";
import { requestRenewal } from "../usecases/request-renewal.js";
import { setRenewalStatus } from "../usecases/set-renewal-status.js";
import { unlinkContract } from "../usecases/unlink-contract.js";
import { writeRenewalBrief } from "../usecases/write-renewal-brief.js";
import { depsOf, notBuiltBecause, param, withStatus } from "./gate.js";

/** vendors.md section 6, contracts (SUP-35 to SUP-48). Every {contractId} is in the reader's entities (scope resolver). */
export function serveContracts(r: RouteRegistrar): void {
  const cid = (req: Parameters<typeof param>[0]) => param(req, "contractId");
  r.serve("GET /v1/contracts", async (req) => listContracts(depsOf(req), req.query));
  r.serve("POST /v1/contracts", withStatus(201, async (req) => createContract(depsOf(req), req.body)));
  r.serve("POST /v1/contracts/merge", async (req) => mergeContracts(depsOf(req), req.body));
  r.serve("POST /v1/contracts/uploads", withStatus(201, async (req) => createUpload(depsOf(req), req.body)));
  r.serve("POST /v1/contracts/uploads/done", withStatus(201, async (req) => createDone(depsOf(req), req.body)));
  r.serve(
    "POST /v1/contracts/uploads/{uploadId}/files",
    notBuiltBecause("filesUpload", "the files of a bulk upload have no store before a supplier is known (supplier_file.supplier_id is required; contract_upload keeps no file list), and reading them needs svc-ai-helpers' AI port"),
  );
  r.serve("GET /v1/contracts/{contractId}", async (req) => getContract(depsOf(req), cid(req)));
  r.serve("PATCH /v1/contracts/{contractId}", async (req) => editContract(depsOf(req), cid(req), req.body));
  r.serve("DELETE /v1/contracts/{contractId}", async (req) => deleteContract(depsOf(req), cid(req)));
  r.serve("POST /v1/contracts/{contractId}/brief", async (req) => writeRenewalBrief(depsOf(req), cid(req)));
  r.serve(
    "POST /v1/contracts/{contractId}/expansion",
    notBuiltBecause("requestExpansion", "an expansion is a purchase request of procurement.md: it needs svc-purchasing's port to open one (none in server/src/ports/v2 AreaPorts)"),
  );
  r.serve("POST /v1/contracts/{contractId}/links", async (req) => linkContract(depsOf(req), cid(req), req.body));
  r.serve("DELETE /v1/contracts/{contractId}/links", async (req) => unlinkContract(depsOf(req), cid(req), req.body));
  r.serve("POST /v1/contracts/{contractId}/read", async (req) => readContract(depsOf(req), cid(req)));
  r.serve("POST /v1/contracts/{contractId}/renewal", withStatus(201, async (req) => requestRenewal(depsOf(req), cid(req), req.body)));
  r.serve("POST /v1/contracts/{contractId}/renewal-status", async (req) => setRenewalStatus(depsOf(req), cid(req), req.body));
}
