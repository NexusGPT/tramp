import { MovementsApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { addDocument } from "../usecases/add-document.js";
import { confirmPair, matchMovement } from "../usecases/confirm-pair.js";
import { getDocumentCheck } from "../usecases/get-document-check.js";
import { getMovement } from "../usecases/get-movement.js";
import { listMovements } from "../usecases/list-movements.js";
import { rejectPair } from "../usecases/reject-pair.js";
import { decideReason, setReason } from "../usecases/set-reason.js";

/**
 * Lane api-movements: the routes of contracts/src/routes.ts whose file is "movements". THIN: each handler parses its
 * inputs with the contract's own schemas (the registrar validated them already; parsing again gives typed values
 * without a cast) and calls its use case. server-core has already checked the session, the scope of every id and the right.
 */
const { MovementParams: Mv, MovementDocumentParams: MvDoc, PairParams: P } = MovementsApi;

export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/movements", async (q) => listMovements(ctxOf(q), { params: undefined, query: MovementsApi.ListMovementsQuery.parse(q.query ?? {}), body: undefined }));
  r.serve("GET /v1/movements/{movementId}", async (q) => getMovement(ctxOf(q), { params: Mv.parse(q.params), query: undefined, body: undefined }));
  r.serve("POST /v1/movements/{movementId}/documents", async (q) =>
    addDocument(ctxOf(q), { params: Mv.parse(q.params), query: undefined, body: MovementsApi.AddDocumentBody.parse(q.body) }),
  );
  r.serve("GET /v1/movements/{movementId}/documents/{documentId}", async (q) => getDocumentCheck(ctxOf(q), { params: MvDoc.parse(q.params), query: undefined, body: undefined }));
  r.serve("POST /v1/movements/{movementId}/match", async (q) => matchMovement(ctxOf(q), { params: Mv.parse(q.params), query: undefined, body: MovementsApi.MatchBody.parse(q.body) }));
  r.serve("PUT /v1/movements/{movementId}/reason", async (q) => setReason(ctxOf(q), { params: Mv.parse(q.params), query: undefined, body: MovementsApi.SetReasonBody.parse(q.body) }));
  r.serve("POST /v1/movements/{movementId}/reason/decision", async (q) =>
    decideReason(ctxOf(q), { params: Mv.parse(q.params), query: undefined, body: MovementsApi.DecideReasonBody.parse(q.body) }),
  );
  r.serve("POST /v1/pairs/{pairId}/confirm", async (q) => confirmPair(ctxOf(q), { params: P.parse(q.params), query: undefined, body: undefined }));
  r.serve("POST /v1/pairs/{pairId}/reject", async (q) => rejectPair(ctxOf(q), { params: P.parse(q.params), query: undefined, body: undefined }));
}
