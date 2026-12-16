/**
 * core-seams-v2: the shared registries of server/src/ports/v2 (docs/CORE-SEAMS-V2.md), by what they DO: pick, refuse,
 * answer 501, delegate. What a request does with them is in the calls-*.spec.ts files (a real app and database).
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  ApiFailure, approvalDecide, areaPort, COMPUTE_ONLY_OPERATIONS, notifyApprovalDecided, readOnlyOperation, registerApprovalSubject, registerAreaPort,
  registerReadOnlyOperation, registerScopeResolver, registerSignInStep, registerTodoProvider, scopeResolverOf,
} from "../../src/ports/index.js";
import type { AreaPorts, Session } from "../../src/ports/index.js";

const undo: Array<() => void> = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()?.();
});
const yes = async () => true;
const no = async () => false;
const codeOf = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof ApiFailure ? e.code : String(e);
  }
};

describe("CS-SCOPE the resolver of a path name is picked by the id's prefix", () => {
  it("a prefixed resolver wins over the name's catch-all for its prefix only; the catch-all answers the rest", () => {
    undo.push(registerScopeResolver("taskId", no));
    undo.push(registerScopeResolver("taskId", yes, { prefixes: ["ctk"] }));
    expect([scopeResolverOf("taskId", "ctk_0123456789"), scopeResolverOf("taskId", "apt_0123456789")]).toEqual([yes, no]);
  });
  it("one (name, prefix) twice, or one name twice without prefixes, is refused at load", () => {
    undo.push(registerScopeResolver("appId", yes, { prefixes: ["dap"] }));
    expect(() => registerScopeResolver("appId", no, { prefixes: ["dap", "sap"] })).toThrow(/already registered/);
    expect(scopeResolverOf("appId", "sap_0123456789"), "a refused registration adds none of its prefixes").toBeUndefined();
    undo.push(registerScopeResolver("domainId", yes));
    expect(() => registerScopeResolver("domainId", no)).toThrow(/already registered/);
  });
});

describe("CS-AREAPORTS a port between areas answers 501 until its owner lands", () => {
  it("expenses and payBacks answer not_built; approvals.decide answers not_built until registered, then delegates", async () => {
    expect([codeOf(() => areaPort("expenses")), codeOf(() => areaPort("payBacks")), codeOf(() => approvalDecide())]).toEqual(["not_built", "not_built", "not_built"]);
    const base = { submit: async () => ({ flowId: "apf_1", state: "pending" }), stateOf: async () => null } satisfies AreaPorts["approvals"];
    undo.push(registerAreaPort("approvals", base));
    expect(codeOf(() => approvalDecide()), "approvals without decide").toBe("not_built");
    undo.pop()?.();
    const asked: unknown[] = [];
    undo.push(registerAreaPort("approvals", { ...base, decide: async (input) => (asked.push(input.subjectId), { flowId: "apf_1", state: "approved" }) }));
    const session = { personId: "per_0123456789" } as unknown as Session;
    expect(await approvalDecide()({ session, subjectType: "pay_back", subjectId: "pbk_0123456789", verdict: "approve" })).toEqual({ flowId: "apf_1", state: "approved" });
    expect(asked).toEqual(["pbk_0123456789"]);
  });
  it("todo providers, approval subjects and the sign-in step are refused twice; a subject no part owns is not told", async () => {
    undo.push(registerTodoProvider("expenses", { rowsFor: async () => [] }));
    expect(() => registerTodoProvider("expenses", { rowsFor: async () => [] })).toThrow(/already registered/);
    undo.push(registerApprovalSubject("pay_back", { onDecided: async () => undefined }));
    expect(() => registerApprovalSubject("pay_back", { onDecided: async () => undefined })).toThrow(/already registered/);
    undo.push(registerSignInStep({ decide: async () => ({ kind: "open" }) }));
    expect(() => registerSignInStep({ decide: async () => ({ kind: "open" }) })).toThrow(/already registered/);
    const db = { query: async () => ({ rows: [] }) } as unknown as Parameters<typeof notifyApprovalDecided>[0]["db"];
    expect(await notifyApprovalDecided({ subjectType: "trip", subjectId: "trp_0123456789", flowState: "approved", round: 1, db })).toBe(false);
  });
});

describe("CS-READONLY a write can never be marked read-only to skip its event row", () => {
  it("registerReadOnlyOperation refuses every write outside the core's compute-only list, whatever its right says", () => {
    for (const op of ["removeShare", "createCreditNote", "exportReport", "createDashboard", "updateCard"]) expect(() => registerReadOnlyOperation(op), op).toThrow(/is a write/);
    expect(() => registerReadOnlyOperation("notAnOperation")).toThrow(/not in the version 2 route table/);
    for (const op of ["runReport", "getReport"]) expect(() => registerReadOnlyOperation(op), op).not.toThrow();
  });
  it("only the compute-only list skips the row: a read_* right on a write does not", () => {
    expect([...COMPUTE_ONLY_OPERATIONS].sort()).toEqual(["checkWorkbook", "drillReport", "evalExcelFormula", "previewExport", "runReport", "suggestTableFilters"]);
    expect([readOnlyOperation({ operationId: "removeShare", action: "read_reports" }), readOnlyOperation({ operationId: "createCreditNote", action: "read_invoice" }), readOnlyOperation({ operationId: "runReport" })]).toEqual([false, false, true]);
  });
});
