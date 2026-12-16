import { randomBytes } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { fileSha256 } from "../core/document-hash.js";
import { ctxOf, dbOf, sessionOf } from "../core/index.js";
import { callOf } from "../core/context.js";
import { ApiFailure, type RouteRegistrar } from "../ports/index.js";
import { registerCaptureScope } from "../areas/mobile-home/capture-scope.js";
import { capturesOf, pgCaptureStore } from "../areas/mobile-home/adapters/capture-store-pg.js";
import { documentUses, fileHasher } from "../areas/mobile-home/adapters/document-uses-pg.js";
import { expensesMatch } from "../areas/mobile-home/adapters/expenses-match.js";
import { budgetLineLabel, pgPaymentFacts } from "../areas/mobile-home/adapters/read-pg.js";
import { reportsSpending, spendLimitLabel } from "../areas/mobile-home/adapters/team-pg.js";
import { CaptureListQuery, CaptureParams, CreateCaptureBody, DocumentParams, MonthQuery, WidgetQuery } from "../areas/mobile-home/schemas.js";
import { deleteCapture, draftPayBackFromCapture, retryCapture, undoCaptureMatch } from "../areas/mobile-home/usecases/capture-moves.js";
import { createCapture, withWords } from "../areas/mobile-home/usecases/create-capture.js";
import { DEFAULT_MIN_APP_VERSION, getAppInfo } from "../areas/mobile-home/usecases/get-app-info.js";
import { getTeamSpending } from "../areas/mobile-home/usecases/get-team-spending.js";
import { getWidget } from "../areas/mobile-home/usecases/get-widget.js";
import { listDocumentUses } from "../areas/mobile-home/usecases/list-document-uses.js";
import { getTodo } from "../usecases/list-todo.js";

/** Route file of lane svc-mobile-home: the 10 routes of V2.v2RoutesOfFile("v2-mobile-home"). Thin: parse, one use case. */
type Schema<T> = { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } };
const parse = <T>(schema: Schema<T>, v: unknown): T => {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  throw new ApiFailure("invalid", "the request does not match this part's shape", { fields: r.error.issues.map((i) => ({ path: `/${i.path.map(String).join("/")}`, problem: i.message })) });
};
const idOf = (prefix: string) => `${prefix}_${randomBytes(15).toString("hex").slice(0, 20)}`;
const captureId = (request: FastifyRequest) => parse(CaptureParams, request.params).captureId;

export default function routes(r: RouteRegistrar): void {
  registerCaptureScope();
  r.serve("GET /v1/app", async (request) => getAppInfo(callOf(request)?.db ?? null, process.env.TRAMP_MIN_APP_VERSION ?? DEFAULT_MIN_APP_VERSION));

  r.serve("GET /v1/documents/{documentId}/uses", async (request) => {
    const ctx = ctxOf(request);
    return listDocumentUses(sessionOf(ctx), parse(DocumentParams, request.params).documentId, (q) => documentUses(dbOf(ctx), fileHasher(ctx.ports.files), q));
  });

  r.serve("GET /v1/widget", async (request) => {
    const ctx = ctxOf(request);
    const session = sessionOf(ctx);
    const q = parse(WidgetQuery, request.query);
    const scope = { organisationId: session.organisationId, entityIds: session.entityIds };
    return getWidget(session, { kind: q.kind, id: q.id ?? null }, {
      now: ctx.ports.clock.now(),
      waitingCount: async () => (await getTodo(ctx, { params: undefined, query: {}, body: undefined })).waiting.count,
      budgetLineLabel: (id) => budgetLineLabel(dbOf(ctx), { id, ...scope }),
      spendLimitLabel: (id) => spendLimitLabel(dbOf(ctx), { id, ...scope, personId: session.personId, financeLead: session.access.role === "finance_lead" }),
    });
  });

  r.serve("GET /v1/team/spending", async (request) => {
    const ctx = ctxOf(request);
    return getTeamSpending(sessionOf(ctx), parse(MonthQuery, request.query).month, (q) => reportsSpending(dbOf(ctx), q));
  });

  r.serve("POST /v1/captures", async (request, reply) => {
    const ctx = ctxOf(request);
    const [db, session] = [dbOf(ctx), sessionOf(ctx)];
    const match = expensesMatch(db, session); // 501 naming the expenses.match port, before anything is written
    const body = parse(CreateCaptureBody, request.body);
    const bytes = Buffer.from(body.file.contentBase64, "base64");
    const store = pgCaptureStore(db);
    const answer = await createCapture(session, {
      clientCaptureId: body.clientCaptureId, source: body.source, takenAt: body.takenAt, forPersonId: body.forPersonId ?? null,
      file: { fileName: body.file.fileName, contentType: body.file.contentType, bytes, sha256: fileSha256(bytes) },
      target: body.target ?? null, foundDetails: body.foundDetails, autoTaken: body.autoTaken,
    }, {
      ...store, payment: pgPaymentFacts(db), match,
      storeFile: (key, b, contentType) => ctx.ports.files.put({ key, bytes: b, contentType }),
      newCaptureId: () => idOf("cap"), newDocumentId: () => idOf("doc"), now: ctx.ports.clock.now(), today: ctx.ports.clock.today(),
      fileKeyOf: (personId, client) => `captures/${session.organisationId}/${personId}/${fileSha256(Buffer.from(client)).slice(0, 32)}`,
      log: (msg, facts) => request.log.warn(facts, msg),
    });
    reply.code(201);
    return answer;
  });

  r.serve("GET /v1/captures", async (request) => {
    const ctx = ctxOf(request);
    const q = parse(CaptureListQuery, request.query);
    const rows = await capturesOf(dbOf(ctx), { personId: sessionOf(ctx).personId, outcome: q.outcome ?? null, from: q.from ?? null, cursor: q.cursor ?? null });
    return { captures: rows.map(withWords), nextCursor: rows.length === 50 ? (rows[49]?.id ?? null) : null };
  });
  r.serve("POST /v1/captures/{captureId}/retry", async (request) => {
    const ctx = ctxOf(request);
    const [db, session] = [dbOf(ctx), sessionOf(ctx)];
    return retryCapture(db, session, captureId(request), expensesMatch(db, session));
  });
  r.serve("POST /v1/captures/{captureId}/pay-back", async (request) => draftPayBackFromCapture(dbOf(ctxOf(request)), sessionOf(ctxOf(request)), captureId(request), (msg, facts) => request.log.error({ event: msg, ...facts }, msg)));
  r.serve("POST /v1/captures/{captureId}/undo", async (request) => undoCaptureMatch(dbOf(ctxOf(request)), sessionOf(ctxOf(request)), captureId(request)));
  r.serve("DELETE /v1/captures/{captureId}", async (request) => deleteCapture(dbOf(ctxOf(request)), sessionOf(ctxOf(request)), captureId(request)));
}
