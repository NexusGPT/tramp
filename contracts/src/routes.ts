import type { z } from "zod";
import * as auth from "./api/auth.js";
import * as bills from "./api/bills.js";
import * as duplicates from "./api/duplicates.js";
import * as entities from "./api/entities.js";
import * as exportApi from "./api/export.js";
import * as devices from "./api/devices.js";
import * as files from "./api/files.js";
import * as movements from "./api/movements.js";
import * as organisation from "./api/organisation.js";
import * as payments from "./api/payments.js";
import * as requests from "./api/requests.js";
import * as service from "./api/service.js";
import * as settings from "./api/settings.js";
import { Me } from "./organisation-model.js";
import type { Action } from "./organisation-model.js";

/**
 * THE ROUTE TABLE: the single source of the interface description (PRD "tramp's service: the four interface lines").
 * - GET /openapi.json is generated from this table (contracts/src/openapi.ts), never written by hand.
 * - Each route file in server/src/routes/ serves the routes whose `file` names it, by "METHOD path".
 * - server/tests/contract.spec.ts fails when a served route and a described route differ, in either direction.
 * Adding a route = one entry here + its handler in the route file named by `file`. Removing = both.
 */

/** Route files under server/src/routes/, one per lane (docs/lane-dag.json). TOTAL list. */
export const ROUTE_FILES = [
  "health",
  "openapi",
  "auth",
  "organisation",
  "entities",
  "movements",
  "requests",
  "duplicates",
  "bills",
  "payments",
  "settings",
  "export",
  "devices",
  "files",
] as const;
export type RouteFile = (typeof ROUTE_FILES)[number];

/** Use-case files under server/src/usecases/, one per use case (backend seam ladder rung 3). */
export const USE_CASES = [
  "request-code",
  "open-session",
  "create-organisation",
  "add-entity",
  "update-organisation",
  "list-todo",
  "summarise-entity",
  "summarise-group",
  "list-movements",
  "get-movement",
  "get-document-check",
  "add-document",
  "set-reason",
  "confirm-pair",
  "reject-pair",
  "draft-request",
  "send-request",
  "list-duplicates",
  "decide-duplicate",
  "list-bills",
  "add-bill",
  "get-bill",
  "approve-bill",
  "reject-bill",
  "correct-bill",
  "create-payment-order",
  "update-rules",
  "invite-person",
  "remove-person",
  "list-connections",
  "renew-connection",
  "export-month",
  "register-device",
  "run-matching",
  "mark-bill-paid",
] as const;
export type UseCase = (typeof USE_CASES)[number];

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * auth 'session': the signed-in person's bearer session (the one scheme, declared once).
 * auth 'open': health, the interface description, and the three sign-in steps (they carry their own code).
 */
export type RouteAuth = "session" | "open";

/** Path and query parameters: a strict object of string-typed fields. */
export type ParamShape = z.ZodObject<Record<string, z.ZodType>>;

export interface RouteSpec {
  operationId: string;
  method: HttpMethod;
  /** OpenAPI form: /v1/movements/{movementId}. */
  path: string;
  file: RouteFile;
  useCase: UseCase | null;
  auth: RouteAuth;
  /** The right checked by server-core before the use case runs; null = only a session (or open). */
  action: Action | null;
  summary: string;
  params?: ParamShape;
  query?: ParamShape;
  body?: z.ZodType;
  status: 200 | 201 | 202;
  response: z.ZodType;
  /** A path parameter that is the REST of the path (slashes kept): described, served as Fastify's "*". */
  restOfPath?: ParamShape;
  /** The success answer's media type; absent = application/json. */
  responseType?: string;
}

/** Path parameters that take the rest of the path. TOTAL with the routes that declare `restOfPath`. */
const REST_PARAMS = ["key"] as const;

export const ROUTES: readonly RouteSpec[] = [
  // ---- service (contract lane) ----
  { operationId: "getHealth", method: "GET", path: "/health", file: "health", useCase: null, auth: "open", action: null, summary: "Service health and the state of each connector.", status: 200, response: service.HealthResponse },
  { operationId: "getOpenApi", method: "GET", path: "/openapi.json", file: "openapi", useCase: null, auth: "open", action: null, summary: "The interface description, generated from the route table.", status: 200, response: service.OpenApiDocument },

  // ---- sign-in (api-auth) ----
  { operationId: "requestCode", method: "POST", path: "/v1/auth/code", file: "auth", useCase: "request-code", auth: "open", action: null, summary: "Send a one-time sign-in code by email. Same answer for every email.", body: auth.RequestCodeBody, status: 202, response: auth.RequestCodeResponse },
  { operationId: "openSession", method: "POST", path: "/v1/auth/session", file: "auth", useCase: "open-session", auth: "open", action: null, summary: "Exchange the code for a session.", body: auth.OpenSessionBody, status: 200, response: auth.OpenSessionAnswer },
  { operationId: "signOut", method: "DELETE", path: "/v1/auth/session", file: "auth", useCase: "open-session", auth: "session", action: null, summary: "End this session.", status: 200, response: auth.SignOutResponse },
  { operationId: "getMe", method: "GET", path: "/v1/me", file: "auth", useCase: "open-session", auth: "session", action: null, summary: "Who is signed in: role, scope, entities in scope, lone mode, group shown.", status: 200, response: Me },

  // ---- organisation (api-organisation) ----
  { operationId: "createOrganisation", method: "POST", path: "/v1/organisation", file: "organisation", useCase: "create-organisation", auth: "open", action: null, summary: "Sign up: create the organisation and its first entity; the person becomes its finance lead.", body: organisation.CreateOrganisationBody, status: 201, response: auth.SessionResponse },
  { operationId: "updateOrganisation", method: "PATCH", path: "/v1/organisation", file: "organisation", useCase: "update-organisation", auth: "session", action: "update_organisation", summary: "Change the organisation's name or its word for an entity.", body: organisation.UpdateOrganisationBody, status: 200, response: organisation.OrganisationResponse },
  { operationId: "addEntity", method: "POST", path: "/v1/organisation/entities", file: "organisation", useCase: "add-entity", auth: "session", action: "add_entity", summary: "Add an entity (a subsidiary, a centre).", body: organisation.AddEntityBody, status: 201, response: organisation.AddEntityResponse },

  // ---- to do, entity, group (api-entities) ----
  { operationId: "getTodo", method: "GET", path: "/v1/todo", file: "entities", useCase: "list-todo", auth: "session", action: "read", summary: "The work waiting on this person, with the shared numbers.", query: entities.TodoQuery, status: 200, response: entities.TodoResponse },
  { operationId: "getEntitySummary", method: "GET", path: "/v1/entities/{entityId}/summary", file: "entities", useCase: "summarise-entity", auth: "session", action: "read", summary: "One entity's counts for a month.", params: entities.EntityParams, query: entities.MonthQuery, status: 200, response: entities.EntitySummary },
  { operationId: "getGroup", method: "GET", path: "/v1/group", file: "entities", useCase: "summarise-group", auth: "session", action: "read", summary: "Every entity in scope at once; 'not shown' with one entity.", query: entities.MonthQuery, status: 200, response: entities.GroupResponse },

  // ---- movements (api-movements) ----
  { operationId: "listMovements", method: "GET", path: "/v1/movements", file: "movements", useCase: "list-movements", auth: "session", action: "read", summary: "Movements of a month with their state (Matched).", query: movements.ListMovementsQuery, status: 200, response: movements.ListMovementsResponse },
  { operationId: "getMovement", method: "GET", path: "/v1/movements/{movementId}", file: "movements", useCase: "get-movement", auth: "session", action: "read", summary: "One payment, its chase and what is missing (Payment).", params: movements.MovementParams, status: 200, response: movements.MovementDetail },
  { operationId: "addDocument", method: "POST", path: "/v1/movements/{movementId}/documents", file: "movements", useCase: "add-document", auth: "session", action: "add_document", summary: "Add a photo or file and check its four details against the payment. Writes no pair.", params: movements.MovementParams, body: movements.AddDocumentBody, status: 201, response: movements.AddDocumentResponse },
  { operationId: "getDocumentCheck", method: "GET", path: "/v1/movements/{movementId}/documents/{documentId}", file: "movements", useCase: "get-document-check", auth: "session", action: "read", summary: "One added document and its check of the four details against the payment (Check the document, Compare).", params: movements.MovementDocumentParams, status: 200, response: movements.AddDocumentResponse },
  { operationId: "matchMovement", method: "POST", path: "/v1/movements/{movementId}/match", file: "movements", useCase: "confirm-pair", auth: "session", action: "confirm_pair", summary: "Match and close, or Accept and match: one confirmed pair, the open item closed.", params: movements.MovementParams, body: movements.MatchBody, status: 200, response: movements.MatchResponse },
  { operationId: "setReason", method: "PUT", path: "/v1/movements/{movementId}/reason", file: "movements", useCase: "set-reason", auth: "session", action: "set_reason", summary: "'I have no document': a reason that waits for the finance lead.", params: movements.MovementParams, body: movements.SetReasonBody, status: 200, response: movements.OpenItemResponse },
  { operationId: "decideReason", method: "POST", path: "/v1/movements/{movementId}/reason/decision", file: "movements", useCase: "set-reason", auth: "session", action: "decide_reason", summary: "The finance lead approves or rejects a reason.", params: movements.MovementParams, body: movements.DecideReasonBody, status: 200, response: movements.OpenItemResponse },
  { operationId: "confirmPair", method: "POST", path: "/v1/pairs/{pairId}/confirm", file: "movements", useCase: "confirm-pair", auth: "session", action: "confirm_pair", summary: "Confirm an uncertain pair proposed by tramp.", params: movements.PairParams, status: 200, response: movements.MatchResponse },
  { operationId: "rejectPair", method: "POST", path: "/v1/pairs/{pairId}/reject", file: "movements", useCase: "reject-pair", auth: "session", action: "confirm_pair", summary: "Reject an uncertain pair; the payment waits again.", params: movements.PairParams, status: 200, response: movements.RejectPairResponse },

  // ---- supplier request (api-requests) ----
  { operationId: "draftRequest", method: "POST", path: "/v1/requests/drafts", file: "requests", useCase: "draft-request", auth: "session", action: "send_request", summary: "The email to the supplier before it leaves, with its one-time tap token.", body: requests.DraftRequestBody, status: 200, response: requests.RequestDraft },
  { operationId: "sendRequest", method: "POST", path: "/v1/requests", file: "requests", useCase: "send-request", auth: "session", action: "send_request", summary: "Send the reviewed email from the entity's mailbox. Refused without the draft's tap token.", body: requests.SendRequestBody, status: 201, response: requests.SendRequestResponse },

  // ---- paid twice (api-duplicates) ----
  { operationId: "listDuplicates", method: "GET", path: "/v1/duplicates", file: "duplicates", useCase: "list-duplicates", auth: "session", action: "read", summary: "Payments made twice.", query: duplicates.ListDuplicatesQuery, status: 200, response: duplicates.ListDuplicatesResponse },
  { operationId: "decideDuplicate", method: "POST", path: "/v1/duplicates/{duplicateId}/decision", file: "duplicates", useCase: "decide-duplicate", auth: "session", action: "decide_duplicate", summary: "Double payment (ask a refund) or two purchases.", params: duplicates.DuplicateParams, body: duplicates.DecideDuplicateBody, status: 200, response: duplicates.DuplicateView },

  // ---- bills (api-bills) ----
  { operationId: "listBills", method: "GET", path: "/v1/bills", file: "bills", useCase: "list-bills", auth: "session", action: "read", summary: "Bills by stage for a due month.", query: bills.ListBillsQuery, status: 200, response: bills.ListBillsResponse },
  { operationId: "addBill", method: "POST", path: "/v1/bills", file: "bills", useCase: "add-bill", auth: "session", action: "add_bill", summary: "Add a bill by photo or file; tramp reads it.", body: bills.AddBillBody, status: 201, response: bills.BillDetail },
  { operationId: "getBill", method: "GET", path: "/v1/bills/{billId}", file: "bills", useCase: "get-bill", auth: "session", action: "read", summary: "One bill, its warnings, its approval steps and, once approved, the payment preview.", params: bills.BillParams, status: 200, response: bills.BillDetail },
  { operationId: "correctBill", method: "PATCH", path: "/v1/bills/{billId}", file: "bills", useCase: "correct-bill", auth: "session", action: "correct_bill", summary: "Correct a value tramp read. A new supplier, total or bank account resets every approval.", params: bills.BillParams, body: bills.CorrectBillBody, status: 200, response: bills.BillDetail },
  { operationId: "submitBill", method: "POST", path: "/v1/bills/{billId}/submit", file: "bills", useCase: "correct-bill", auth: "session", action: "correct_bill", summary: "The values are checked: the bill goes to approval.", params: bills.BillParams, status: 200, response: bills.BillDetail },
  { operationId: "approveBill", method: "POST", path: "/v1/bills/{billId}/approve", file: "bills", useCase: "approve-bill", auth: "session", action: "approve_bill", summary: "Approve the current step. The creator never approves (except alone).", params: bills.BillParams, body: bills.ApproveBillBody, status: 200, response: bills.BillDetail },
  { operationId: "rejectBill", method: "POST", path: "/v1/bills/{billId}/reject", file: "bills", useCase: "reject-bill", auth: "session", action: "approve_bill", summary: "Reject the bill with a reason.", params: bills.BillParams, body: bills.RejectBillBody, status: 200, response: bills.BillDetail },

  // ---- pay (api-payments) ----
  { operationId: "createPaymentOrder", method: "POST", path: "/v1/bills/{billId}/payment-order", file: "payments", useCase: "create-payment-order", auth: "session", action: "pay_bill", summary: "Pay with your bank: one payment order per bill, refused before every approval.", params: bills.BillParams, body: payments.CreatePaymentOrderBody, status: 201, response: payments.CreatePaymentOrderResponse },
  { operationId: "getPaymentReturn", method: "GET", path: "/payments/done", file: "payments", useCase: null, auth: "open", action: null, summary: "The page a person lands on when the bank sends them back after approving a payment.", status: 200, response: payments.PaymentReturnPage, responseType: "text/html" },

  // ---- rules, people, connections (api-settings) ----
  { operationId: "getRules", method: "GET", path: "/v1/entities/{entityId}/rules", file: "settings", useCase: "update-rules", auth: "session", action: "read", summary: "An entity's approval threshold and chase rhythm.", params: entities.EntityParams, status: 200, response: settings.Rules },
  { operationId: "updateRules", method: "PUT", path: "/v1/entities/{entityId}/rules", file: "settings", useCase: "update-rules", auth: "session", action: "change_rules", summary: "Change an entity's rules. Absent field = unchanged.", params: entities.EntityParams, body: settings.UpdateRulesBody, status: 200, response: settings.Rules },
  { operationId: "listPeople", method: "GET", path: "/v1/people", file: "settings", useCase: "invite-person", auth: "session", action: "read", summary: "The people of the organisation, with role and scope.", status: 200, response: settings.PeopleResponse },
  { operationId: "invitePerson", method: "POST", path: "/v1/people", file: "settings", useCase: "invite-person", auth: "session", action: "invite_person", summary: "Invite a person with a role and a scope; one code mail goes out.", body: settings.InvitePersonBody, status: 201, response: settings.PersonResponse },
  { operationId: "removePerson", method: "DELETE", path: "/v1/people/{personId}", file: "settings", useCase: "remove-person", auth: "session", action: "remove_person", summary: "Remove a person's access.", params: settings.PersonParams, status: 200, response: settings.PersonResponse },
  { operationId: "listConnections", method: "GET", path: "/v1/connections", file: "settings", useCase: "list-connections", auth: "session", action: "read", summary: "Bank and mailbox links per entity, with the date an approval is due.", status: 200, response: settings.ConnectionsResponse },
  { operationId: "startConnection", method: "POST", path: "/v1/connections", file: "settings", useCase: "renew-connection", auth: "session", action: "manage_connection", summary: "Start a bank or mailbox link for an entity.", body: settings.StartConnectionBody, status: 201, response: settings.ConnectionResponse },
  { operationId: "renewConnection", method: "POST", path: "/v1/connections/{connectionId}/renew", file: "settings", useCase: "renew-connection", auth: "session", action: "manage_connection", summary: "Renew a link before its consent ends.", params: settings.ConnectionParams, status: 200, response: settings.ConnectionResponse },

  // ---- month export (api-export) ----
  { operationId: "exportMonth", method: "GET", path: "/v1/entities/{entityId}/exports/{month}", file: "export", useCase: "export-month", auth: "session", action: "export_month", summary: "One zip per entity and month for the accountant.", params: exportApi.ExportParams, status: 200, response: exportApi.ExportResponse },

  // ---- phones (api-devices) ----
  // ---- signed file links of the disk and postgres stores (docs/CONTRACT-DELTAS.md 11) ----
  { operationId: "putFile", method: "PUT", path: "/files/{key}", file: "files", useCase: null, auth: "open", action: null, summary: "The bytes of a large upload through the one-use write link the service signed: signature, expiry, size and type only.", restOfPath: files.FilePath, query: files.FileWriteQuery, status: 200, response: files.FileWritten },
  { operationId: "getFile", method: "GET", path: "/files/{key}", file: "files", useCase: null, auth: "open", action: null, summary: "A stored file through the signed link tramp issued: good signature and expiry only.", restOfPath: files.FilePath, query: files.FileLinkQuery, status: 200, response: files.FileBytes, responseType: "application/octet-stream" },

  { operationId: "registerDevice", method: "PUT", path: "/v1/devices", file: "devices", useCase: "register-device", auth: "session", action: "register_device", summary: "Register this phone for notifications; a second register replaces it.", body: devices.RegisterDeviceBody, status: 200, response: devices.RegisterDeviceResponse },
];

/** "METHOD path" in OpenAPI form: the key a route file serves and the contract test compares. */
export function routeKey(r: Pick<RouteSpec, "method" | "path">): string {
  return `${r.method} ${r.path}`;
}

export function routesOfFile(file: RouteFile): RouteSpec[] {
  return ROUTES.filter((r) => r.file === file);
}

/** OpenAPI path → Fastify path: /v1/movements/{movementId} → /v1/movements/:movementId. */
export function toFastifyPath(openApiPath: string): string {
  const rest = new RegExp(`/\\{(${REST_PARAMS.join("|")})\\}$`);
  return openApiPath.replace(rest, "/*").replace(/\{([A-Za-z0-9_]+)\}/g, ":$1");
}
/** Fastify path → OpenAPI path. */
export function toOpenApiPath(fastifyPath: string): string {
  return fastifyPath.replace(/\/\*$/, `/{${REST_PARAMS[0]}}`).replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}
