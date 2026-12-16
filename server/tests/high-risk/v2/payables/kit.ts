/**
 * The kit of the version 2 money tests of five areas: BILL (docs/spec/bill-pay.md), SUP (vendors.md), PUR
 * (procurement.md), APR (approvals.md) and CASH (cash-forecast.md). One spec file per row of each area's section 9
 * ("High-risk rows"); each file names its row in its first line and in its test title.
 *
 * The service under test is the version 1 rig (../../rig.ts): the real app on its own scratch database with the
 * demo seed of 17 Nov 2026, people signing in with the email code, a bank port that counts createPayment calls,
 * and the mail port as a sink. Every request goes through `call()`, which reads method, path and success status
 * from the contract (`ROUTES` of version 1, `V2.V2_ROUTES` of version 2) by operationId: a renamed or missing
 * request fails at load, never silently.
 *
 * GATE. A version 2 route answers 501 not_built until its route file lands (server/src/core/hooks.ts). So that the
 * shared suite stays usable for every other lane, a test is SKIPPED while one of the version 2 route files it needs
 * is absent, and its skip line names the missing files. With TRAMP_HR_V2=red every test runs anyway: that is the
 * red-first proof against the stubs. The day the last needed route file lands the test runs by default, and the
 * area part must turn it green.
 *
 * OPEN BODIES. Version 2 bodies are open until each area part freezes them (docs/CONTRACT-V2.md "Requests"). The
 * bodies here are written from the In cell of each area's section 6, with the area's own field words in camelCase.
 * Where a test needs setup whose shape the spec leaves open (a policy tree, a release step), the shape lives in ONE
 * helper below, so a frozen body is a one-place change; a part that freezes another shape hands it back to this
 * lane with the area file's line.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROUTES, V2 } from "@tramp/contracts";
import { expect, it } from "vitest";
import { AURORE, COBALT, IBAN, LUMEN, ORG } from "../../../../seed/data/group.js";
import { CAMILLE, freshEmail, MARC, RIG_TIMEOUT_MS, SERVER_DIR, startRig, TEST_TIMEOUT_MS } from "../../rig.js";
import type { Answer, Rig, RigOptions, SignedIn } from "../../rig.js";
import { openDatabase } from "../../../../src/core/index.js";
import { loadAreaJobs } from "../../../../src/jobs/index.js";
import { areaPort } from "../../../../src/ports/v2/index.js";

export { CAMILLE, count, fixtureFile, freshEmail, lit, MARC, money, readValues } from "../../rig.js";
export type { Answer, Rig, SignedIn };

/** The other people of the version 1 seed (server/seed/data/group.ts). */
export const SOFIA = "sofia@centres-example.test"; // member, Centre Lumen
export const YANN = "yann@centres-example.test"; // member, Centre Cobalt

/** Ids of the version 1 demo seed (server/seed/data/group.ts, aurore-bills.ts). Each test reads one back as its control. */
export const SEED = {
  org: ORG,
  aurore: AURORE,
  lumen: LUMEN,
  cobalt: COBALT,
  iban: IBAN,
  supplier: {
    delvaux: "sup_delvaux01",
    elec: "sup_elecbenel",
    brasserie: "sup_brasslum1",
    garage: "sup_garagenord",
    papeterie: "sup_papouest1",
  },
  bill: {
    /** Delvaux DT-2026-118, €1,633.46, Aurore, to_approve at step 1 of 2, new bank account BE34 0019 9471 8821. */
    delvaux: "bill_dt2026118",
    /** Elec Benelux EB-5521, €1,092.18, Aurore, both approvals given (to_pay). */
    elec: "bill_eb5521000",
    /** Brasserie Lumen BL-8802, €2,493.26, Aurore, both approvals given (to_pay). */
    brasserie: "bill_bl8802000",
  },
} as const;

// ------------------------------------------------------------------------------------------------ the contract
interface Row {
  operationId: string;
  method: string;
  path: string;
  status: number;
  file: string;
  v2: boolean;
}
const TABLE = new Map<string, Row>();
for (const r of ROUTES) TABLE.set(r.operationId, { operationId: r.operationId, method: r.method, path: r.path, status: r.status, file: r.file, v2: false });
for (const r of V2.V2_ROUTES) TABLE.set(r.operationId, { operationId: r.operationId, method: r.method, path: r.path, status: r.status, file: r.file, v2: true });

/** The contract's row of one request, by operationId. Unknown → throws (a test names only real requests). */
export function route(operationId: string): Row {
  const r = TABLE.get(operationId);
  if (!r) throw new Error(`no request '${operationId}' in the contract (version 1 ROUTES or V2.V2_ROUTES)`);
  return r;
}

const used = new Set<string>();

export interface CallInput {
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  /** A token other than the signed-in person's (a portal session, a link token); null sends none. */
  token?: string | null;
}

/** One request by operationId, as `who` (null: no session). */
export async function call(rig: Rig, who: SignedIn | null, operationId: string, input: CallInput = {}): Promise<Answer> {
  const r = route(operationId);
  used.add(operationId);
  let path = r.path.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, name: string) => {
    const v = input.params?.[name];
    if (v === undefined) throw new Error(`${operationId}: the path parameter {${name}} is missing`);
    return encodeURIComponent(v);
  });
  if (input.query) path += `?${new URLSearchParams(Object.entries(input.query).map(([k, v]) => [k, String(v)])).toString()}`;
  const token = input.token === null ? undefined : (input.token ?? who?.token);
  const hasBody = r.method === "POST" || r.method === "PUT" || r.method === "PATCH";
  return rig.call(r.method, path, { ...(token ? { token } : {}), ...(input.body !== undefined ? { body: input.body } : hasBody ? { body: {} } : {}) });
}

/** The request succeeded with the contract's own success status. */
export function done(a: Answer, operationId: string, what: string): void {
  const status = route(operationId).status;
  expect(a.status, `${what}: ${operationId} must answer ${status}; the service answered ${a.status} ${a.text.slice(0, 300)}`).toBe(status);
}

/** The request was refused with this error word and its status (V2.V2_ERROR_STATUS). */
export function refused(a: Answer, code: V2.V2ErrorCode, what: string): void {
  const status = V2.V2_ERROR_STATUS[code];
  const got = (a.body as { error?: { code?: string } } | null)?.error?.code;
  expect(`${a.status} ${got}`, `${what}: must be refused ${status} ${code}; the service answered ${a.status} ${a.text.slice(0, 300)}`).toBe(`${status} ${code}`);
}

// ------------------------------------------------------------------------------------------------ reading answers
/** Every object inside an answer for which `pick` holds, depth first. */
export function objects(body: unknown, pick: (o: Record<string, unknown>) => boolean): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (pick(o)) out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(body);
  return out;
}

/**
 * Every string anywhere in an answer that is an id of this record: its prefix in V2.V2_ID_PREFIX, or, for a store
 * the data map does not list yet (docs/CONTRACT-V2.md "Known gaps"), the prefix its area file gives, written as
 * `prefix:<p>` at the call site with that line.
 */
export function idsOf(body: unknown, record: string): string[] {
  const prefix = record.startsWith("prefix:") ? record.slice("prefix:".length) : (V2.V2_ID_PREFIX as Record<string, string | null>)[record];
  if (typeof prefix !== "string") throw new Error(`the record ${record} has no id prefix`);
  const re = new RegExp(`^${prefix}_[0-9a-z]{6,40}$`);
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string" && re.test(v)) out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(body);
  return [...new Set(out)];
}

/** The id of the record an answer is about: the first id of that record in it. */
export function idOf(body: unknown, record: string, what: string): string {
  const ids = idsOf(body, record);
  expect(ids.length, `${what}: the answer must carry a ${String(record)} id; it was ${JSON.stringify(body).slice(0, 300)}`).toBeGreaterThan(0);
  return ids[0]!;
}

/** The supplier's six-digit form code (vendors.md SUP-25): asked on the form, read from the mail sink's body. */
export async function supplierFormCode(rig: Rig, formToken: string): Promise<string> {
  const sink = rig.ports.mail as unknown as { messages?: () => Array<{ body?: string }> };
  if (typeof sink.messages !== "function") throw new Error("the mail port is not the sink: the form code cannot be read");
  const before = sink.messages().length;
  done(await call(rig, null, "supplierFormCode", { params: { token: formToken } }), "supplierFormCode", "the supplier asks for its form code");
  const code = sink.messages().slice(before).map((m) => /\b(\d{6})\b/.exec(m.body ?? "")?.[1]).find((c) => c !== undefined);
  expect(code, "the form code mail carries six digits").toBeDefined();
  return code as string;
}

/** The supplier_change ids whose own record names this IBAN (spaces ignored): the seed holds a pending change of its own. */
export function changeIdsNaming(body: unknown, iban: string): string[] {
  const flat = (s: string) => s.replace(/\s+/g, "");
  const hits: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v === null || typeof v !== "object") return;
    const own = idsOf(Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")), "supplier_change");
    if (own.length > 0 && flat(JSON.stringify(v)).includes(flat(iban))) hits.push(own[0]!);
    Object.values(v).forEach(walk);
  };
  walk(body);
  return hits;
}

/** The text of an answer, for "holds no X" checks. */
export function text(a: Answer | unknown): string {
  return typeof a === "object" && a !== null && "text" in (a as Answer) ? (a as Answer).text : JSON.stringify(a);
}

// ------------------------------------------------------------------------------------------------ the world
export async function mailCount(rig: Rig): Promise<number> {
  return (await rig.ports.mail.sent()).length;
}

/** Bank calls to one IBAN (spaces ignored). */
export function bankCallsTo(rig: Rig, iban: string): number {
  const n = iban.replace(/\s+/g, "");
  return rig.bankCalls.filter((c) => c.toIban.replace(/\s+/g, "") === n).length;
}

/** A new person through version 1's invite (POST /v1/people), signed in. Names come from the area files. */
export async function person(rig: Rig, lead: SignedIn, name: string, role: "member" | "finance_lead" | "accountant", entities: string[] | "organisation"): Promise<SignedIn> {
  const scope = entities === "organisation" ? { kind: "organisation" } : { kind: "entities", entityIds: entities };
  return rig.invite(lead, { name, email: freshEmail(name.toLowerCase().replace(/[^a-z]/g, "")), access: { role, scope } });
}

export async function signInCamille(rig: Rig): Promise<SignedIn> {
  return rig.signIn(CAMILLE);
}
export async function signInMarc(rig: Rig): Promise<SignedIn> {
  return rig.signIn(MARC);
}

// ------------------------------------------------------------------------------------------------ bills (version 1)
export interface BillView {
  billId: string;
  stage: string;
  warnings: string[];
  approval: { stepsTotal: number; currentStep: number | null };
}

export async function getBill(rig: Rig, who: SignedIn, billId: string): Promise<BillView> {
  const a = await call(rig, who, "getBill", { params: { billId } });
  done(a, "getBill", `read bill ${billId}`);
  return a.body as BillView;
}

/** Version 1 approve of the current step, with every warning shown. */
export async function approveV1(rig: Rig, who: SignedIn, billId: string): Promise<Answer> {
  const bill = await getBill(rig, who, billId);
  return call(rig, who, "approveBill", { params: { billId }, body: { warningsShown: bill.warnings } });
}

/** A new bill by photo (version 1 addBill), read by the rig's fixture reader, then submitted to approval. */
export async function addBill(rig: Rig, who: SignedIn, entityId: string, fixtureKey: string): Promise<string> {
  const file = { fileName: `${fixtureKey}.jpg`, contentType: "image/jpeg", contentBase64: Buffer.from(`tramp-high-risk-fixture:${fixtureKey}`, "utf8").toString("base64") };
  const added = await call(rig, who, "addBill", { body: { entityId, source: "photo", file } });
  done(added, "addBill", `add the bill ${fixtureKey}`);
  const billId = (added.body as BillView).billId;
  done(await call(rig, who, "submitBill", { params: { billId } }), "submitBill", `submit the bill ${fixtureKey}`);
  return billId;
}

// ------------------------------------------------------------------------------------------------ approvals (version 2)
/**
 * The open approval task of a subject for this person: listApprovals (view `mine`) holds a row of W1 per task, with
 * the flow and task ids (approvals.md section 6). The row is found by the subject's id anywhere in it.
 */
export async function taskOf(rig: Rig, who: SignedIn, subjectId: string): Promise<{ flowId: string; taskId: string }> {
  const list = await call(rig, who, "listApprovals", { query: { view: "mine" } });
  done(list, "listApprovals", `list the approvals waiting on ${who.me.person.name}`);
  const row = objects(list.body, (o) => JSON.stringify(o).includes(subjectId) && idsOf(o, "approval_flow").length > 0 && idsOf(o, "approval_task").length > 0).pop();
  expect(row, `the approvals of ${who.me.person.name} must hold a task on ${subjectId}: ${list.text.slice(0, 300)}`).toBeDefined();
  return { flowId: idsOf(row, "approval_flow")[0]!, taskId: idsOf(row, "approval_task")[0]! };
}

/** The flow of a subject as an admin sees it (any person's task): read through listApprovals view `others`. */
export async function flowOf(rig: Rig, lead: SignedIn, subjectId: string): Promise<string> {
  for (const view of ["mine", "others"]) {
    const list = await call(rig, lead, "listApprovals", { query: { view } });
    done(list, "listApprovals", `list the approvals (${view})`);
    const row = objects(list.body, (o) => JSON.stringify(o).includes(subjectId) && idsOf(o, "approval_flow").length > 0).pop();
    if (row) return idsOf(row, "approval_flow")[0]!;
  }
  throw new Error(`no approval flow holds ${subjectId}`);
}

/** approveItem on the person's own task of a subject (approvals.md: taskId, warningsShown[]). */
export async function approveItem(rig: Rig, who: SignedIn, flowId: string, taskId: string, warningsShown: string[] = []): Promise<Answer> {
  return call(rig, who, "approveItem", { params: { flowId }, body: { taskId, warningsShown, checklistTicked: [], asException: false, reason: null } });
}

/**
 * Publishes a policy of one subject type for one entity whose steps each require named people (approvals.md W4:
 * "Require approval" nodes). The tree shape is open until svc-approvals freezes it: this is the one place it lives.
 */
export async function publishPolicy(rig: Rig, lead: SignedIn, input: { entityId: string; subjectType: string; steps: Array<{ personIds: string[] } | { node: Record<string, unknown> }> }): Promise<{ policyId: string; answer: Answer }> {
  const created = await call(rig, lead, "createPolicy", { body: { entityId: input.entityId, subjectType: input.subjectType, programId: null, startFrom: "empty" } });
  done(created, "createPolicy", `create the ${input.subjectType} policy`);
  const policyId = idOf(created.body, "approval_policy", "createPolicy");
  const tree = { nodes: input.steps.map((s, i) => ("node" in s ? { id: `step${i + 1}`, ...s.node } : { id: `step${i + 1}`, kind: "require_approval", mode: "require_all", approvers: s.personIds.map((personId) => ({ kind: "person", personId })) })) };
  // A draft names the version in force (approvals.md: null only for a policy's first draft; the seed puts some in force).
  const baseVersion = (created.body as { current?: { number?: number } | null }).current?.number ?? null;
  done(await call(rig, lead, "saveDraft", { params: { policyId }, body: { tree, baseVersion } }), "saveDraft", "save the policy draft");
  const answer = await call(rig, lead, "publishPolicy", { params: { policyId }, body: { baseVersion, changeNote: "high-risk test" } });
  return { policyId, answer };
}

/** The task ids of a flow, in the order getApprovalFlow lists them (approvals.md: the flow, its tasks, approvals). */
export async function flowTasks(rig: Rig, lead: SignedIn, flowId: string): Promise<{ tasks: string[]; flow: Answer }> {
  const flow = await call(rig, lead, "getApprovalFlow", { params: { flowId } });
  done(flow, "getApprovalFlow", `read the flow ${flowId}`);
  return { tasks: idsOf(flow.body, "approval_task"), flow };
}

/** A pay-back (reimbursements.md createPayBack: kind, values, receipts, payeePersonId). */
export async function payBack(rig: Rig, who: SignedIn, entityId: string, cents: number, description: string): Promise<string> {
  const a = await call(rig, who, "createPayBack", { body: { kind: "expense", entityId, values: { amount: { cents, currency: "EUR" }, date: "2026-11-14", description }, receipts: [] } });
  done(a, "createPayBack", `${who.me.person.name} asks a pay-back of ${cents} cents`);
  return idOf(a.body, "pay_back", "createPayBack");
}

/**
 * A developer token of the person's organisation (developer-platform.md: createDevApp with the client credentials
 * grant, then createToken). The shapes are open until svc-developer freezes them; they live here only.
 */
export async function devToken(rig: Rig, lead: SignedIn, scopes: string[]): Promise<string> {
  const app = await call(rig, lead, "createDevApp", { body: { name: "HR test system", reach: "organisation", grantTypes: ["client_credentials"], scopes, redirectUris: [], termsAccepted: true } });
  done(app, "createDevApp", "create a developer app");
  const clientId = objects(app.body, (o) => typeof o.clientId === "string")[0]?.clientId;
  const clientSecret = objects(app.body, (o) => typeof o.clientSecret === "string")[0]?.clientSecret;
  expect(typeof clientId === "string" && typeof clientSecret === "string", "the app answer carries its client id and secret").toBe(true);
  const tok = await call(rig, null, "createToken", { body: { grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, scope: scopes.join(" ") } });
  done(tok, "createToken", "get the developer token");
  const access = objects(tok.body, (o) => typeof o.access_token === "string")[0]?.access_token;
  expect(typeof access, "the token answer carries access_token").toBe("string");
  return access as string;
}

// ------------------------------------------------------------------------------------------------ outside parties
/**
 * A tap token for one message to an outside party: notifications.md `POST /v1/outside-messages/drafts`
 * (draftOutsideMessage: kind, subjectType, subjectId, toAddress?) answers the draft with its one-use tap token.
 */
export async function tapToken(rig: Rig, who: SignedIn, input: { kind: string; subjectType: string; subjectId: string; toAddress?: string }): Promise<{ token: string; draft: Answer }> {
  const draft = await call(rig, who, "draftOutsideMessage", { body: input });
  done(draft, "draftOutsideMessage", `draft the ${input.kind} message`);
  const token = objects(draft.body, (o) => typeof o.tapToken === "string")[0]?.tapToken;
  expect(typeof token, `the draft must carry a tapToken: ${draft.text.slice(0, 300)}`).toBe("string");
  return { token: token as string, draft };
}

/** A supplier portal session (bill-pay.md: portal sign-in by email code, "as version 1 sign-in"). */
export async function portalSignIn(rig: Rig, email: string): Promise<string> {
  done(await call(rig, null, "createCode", { body: { email } }), "createCode", `portal code for ${email}`);
  const sent = (await rig.ports.sender.sent()).filter((s) => s.to.toLowerCase() === email.toLowerCase());
  expect(sent.length, `the portal code for ${email} must be in the sender's sink`).toBeGreaterThan(0);
  const session = await call(rig, null, "createSession", { body: { email, code: sent[sent.length - 1]!.code } });
  done(session, "createSession", `portal session for ${email}`);
  const token = objects(session.body, (o) => typeof o.token === "string")[0]?.token;
  expect(typeof token, `the portal session must carry a token: ${session.text.slice(0, 300)}`).toBe("string");
  return token as string;
}

/**
 * Delivers one inbound email to an intake address. extension.md EXT-22 has the intake job read "the mail port for
 * new messages sent to that address", but no read of that kind is frozen on MailPort yet (it has only
 * searchBySupplierDomain, send and sent). Until svc-bills-intake names its read and its fake, this helper fails with
 * that message: the part hands the method back to this lane, and only this helper changes.
 */
export async function deliverToIntake(rig: Rig, mail: { to: string; from: string; subject: string; attachment: { fileName: string; contentType: string; bytes: Uint8Array } }): Promise<void> {
  const port = rig.ports.mail as unknown as Record<string, unknown>;
  const deliver = port.deliverForTest;
  if (typeof deliver !== "function") {
    throw new Error(`no inbound mail seam: MailPort has no read of mail sent to an intake address (extension.md EXT-22). svc-bills-intake names it and its fake, then hands it to tests-money-payables. Mail to deliver: from ${mail.from} to ${mail.to}`);
  }
  await (deliver as (m: typeof mail) => Promise<void>).call(rig.ports.mail, mail);
}

/**
 * Runs every job of one area once, as the scheduler would on `today` (server/src/jobs/index.ts loadAreaJobs; the
 * jobs of server/src/areas/<area>/jobs.ts). No job for the area is a failure: the area has not landed.
 */
export async function runAreaJobs(rig: Rig, area: string, today: string): Promise<string[]> {
  const jobs = (await loadAreaJobs()).filter((j) => j.area === area);
  expect(jobs.length, `the area ${area} must have its jobs (server/src/areas/${area}/jobs.ts)`).toBeGreaterThan(0);
  const db = openDatabase(rig.env, () => undefined);
  expect(db, "the jobs need the scratch database").not.toBeNull();
  try {
    for (const j of jobs) await j.run({ db: db!, ports: rig.ports, log: () => undefined }, { today, now: `${today}T09:00:00+01:00` });
  } finally {
    await db!.close();
  }
  return jobs.map((j) => j.name);
}

// ------------------------------------------------------------------------------------------------ programs and AI
/** The first spend program the person can use (budgets.md listPrograms; a purchase request needs one, procurement.md 5). */
export async function firstProgram(rig: Rig, who: SignedIn): Promise<string> {
  const list = await call(rig, who, "listPrograms");
  done(list, "listPrograms", "list the spend programs");
  return idOf(list.body, "prefix:prg", "listPrograms");
}

/** Records every input given to the AI port of the areas (ai-agents.md, registered by svc-ai-helpers). */
export function spyOnAi(): Array<Record<string, unknown>> {
  const calls: Array<Record<string, unknown>> = [];
  const ai = areaPort("ai");
  const original = ai.propose.bind(ai);
  ai.propose = async (input) => {
    calls.push(input as unknown as Record<string, unknown>);
    return original(input);
  };
  return calls;
}

// ------------------------------------------------------------------------------------------------ suppliers (vendors.md)
/**
 * Sends a supplier request (vendors.md W7: draftSupplierRequest with asks and entity, then sendSupplierRequest with
 * the draft and its tap token) and returns the supplier form token of its link (`/v1/supplier-form/{token}`), read
 * from the draft or the send answer.
 */
export async function sendSupplierForm(rig: Rig, who: SignedIn, supplierId: string, entityId: string, asks: string[]): Promise<{ formToken: string; sent: Answer }> {
  const draft = await call(rig, who, "draftSupplierRequest", { params: { supplierId }, body: { asks, entityId } });
  done(draft, "draftSupplierRequest", `draft the request to ${supplierId}`);
  const tap = objects(draft.body, (o) => typeof o.tapToken === "string")[0]?.tapToken;
  expect(typeof tap, `the draft carries its tap token: ${draft.text.slice(0, 200)}`).toBe("string");
  const sent = await call(rig, who, "sendSupplierRequest", { params: { supplierId }, body: { draft: draft.body, tapToken: tap } });
  done(sent, "sendSupplierRequest", `send the request to ${supplierId}`);
  const m = /supplier-form\/([A-Za-z0-9_-]{8,})/.exec(`${draft.text} ${sent.text}`);
  expect(m, "the request carries its supplier form link").not.toBeNull();
  return { formToken: m![1]!, sent };
}

// ------------------------------------------------------------------------------------------------ time and files
/** A service clock the test moves by day (the rig's `clock` option); it starts on the seed's 17 Nov 2026. */
export function movableClock(start = "2026-11-17"): { clock: { today: () => string; now: () => string }; set: (day: string) => void } {
  let day = start;
  return { clock: { today: () => day, now: () => `${day}T10:00:00+01:00` }, set: (d) => (day = d) };
}

/** The text of a file an answer links to: a link of the service itself is read in-process; inline base64 is decoded. */
export async function fileText(rig: Rig, answer: Answer, what: string): Promise<string> {
  const inline = objects(answer.body, (o) => typeof o.contentBase64 === "string")[0]?.contentBase64;
  if (typeof inline === "string") return Buffer.from(inline, "base64").toString("utf8");
  const url = objects(answer.body, (o) => typeof o.url === "string")[0]?.url;
  if (typeof url !== "string") return answer.text;
  const u = new URL(url, "http://tramp.local");
  const got = await rig.app.inject({ method: "GET", url: `${u.pathname}${u.search}` });
  expect(got.statusCode, `${what}: the link ${u.pathname} opens in the test service; it answered ${got.statusCode}`).toBe(200);
  return got.body;
}

/** A refusal with any one of these words (a row that says only "is refused"). */
export function refusedOneOf(a: Answer, codes: V2.V2ErrorCode[], what: string): void {
  const got = (a.body as { error?: { code?: string } } | null)?.error?.code;
  const ok = codes.some((c) => V2.V2_ERROR_STATUS[c] === a.status && c === got);
  expect(ok, `${what}: must be refused (${codes.join(" or ")}); the service answered ${a.status} ${a.text.slice(0, 300)}`).toBe(true);
}

// ------------------------------------------------------------------------------------------------ the test wrapper
export interface Gate {
  /** The requests the test makes (operationIds) and any route file of the part that serves an extension ("v2-…"). */
  needs: string[];
}

/**
 * One high-risk row as one test. `needs` names every version 2 request the test makes (checked at the end of a
 * green run) and any extra route file. The rig starts inside the test, so a skipped test costs nothing.
 */
export function hr(rowId: string, source: string, risk: string, needs: string[], body: (rig: Rig) => Promise<void>, opts: Partial<RigOptions> = {}): void {
  const files = new Set<string>();
  for (const n of needs) {
    if (n.startsWith("v2-")) files.add(n);
    else {
      const r = route(n);
      if (r.v2) files.add(r.file);
    }
  }
  const missing = [...files].sort().filter((f) => !existsSync(join(SERVER_DIR, "src", "routes", `${f}.ts`)));
  const title = `${rowId} ${risk} (${source} section 9)`;
  if (missing.length > 0 && process.env.TRAMP_HR_V2 !== "red") {
    it.skip(`${title}: waits for ${missing.map((f) => `server/src/routes/${f}.ts`).join(", ")} (TRAMP_HR_V2=red runs it now)`, () => {});
    return;
  }
  it(title, { timeout: RIG_TIMEOUT_MS + TEST_TIMEOUT_MS }, async () => {
    used.clear();
    const rig = await startRig({ name: rowId.toLowerCase().replace(/[^a-z0-9]/g, ""), seed: true, ...opts });
    try {
      await body(rig);
      const undeclared = [...used].filter((o) => route(o).v2 && !needs.includes(o));
      expect(undeclared, `${rowId}: every version 2 request the test makes is in its needs list (the gate reads it)`).toEqual([]);
    } finally {
      await rig.close();
    }
  });
}
