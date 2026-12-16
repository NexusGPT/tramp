/**
 * core-seams-v3 items 6, 8, 9 and 10 (docs/CORE-SEAMS-V2.md "Core round 3"): the AreaPorts and To do provider types
 * a part registers and calls. The type check is part of the test: a field missing from AreaPorts fails `tsc` on this file (red on bc2085ee).
 */
import { afterEach, describe, expect, it } from "vitest";
import { approvalSubmitAsSystem, areaPort, registerAreaPort, registerTodoProvider, todoProviders } from "../../src/ports/index.js";
import type { AreaPorts } from "../../src/ports/index.js";

const undo: Array<() => void> = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()?.();
});

describe("CS3-PORTS AreaPorts of round 3", () => {
  it("item 10: sync.queue takes the subject's entityId and hands it to svc-sync", async () => {
    const got: Array<Parameters<AreaPorts["sync"]["queue"]>[0]> = [];
    undo.push(registerAreaPort("sync", { queue: async (input) => (got.push(input), { syncItemId: "syi_0000000001" }) }));
    await areaPort("sync").queue({ subjectType: "bill", subjectId: "bil_0000000001", entityId: "ent_cobalt01", writtenByArea: "bill-pay", operation: "reverse", accountingDate: "2026-11-17", amount: { cents: 100, currency: "EUR" } });
    expect(got.map((g) => g.entityId)).toEqual(["ent_cobalt01"]);
  });

  const stand = (seen: unknown[], withSystem: boolean): AreaPorts["approvals"] => ({
    submit: async (input) => (seen.push(input), { flowId: "apf_0000000001", state: "pending" }),
    stateOf: async () => null,
    ...(withSystem ? { submitAsSystem: async (input: Parameters<NonNullable<AreaPorts["approvals"]["submitAsSystem"]>>[0]) => (seen.push(input), { flowId: "apf_0000000002", state: "pending" }) } : {}),
  });

  it("item 8: a job or the portal submits with no person through approvals.submitAsSystem, naming its system submitter; 501 until registered", async () => {
    const seen: unknown[] = [];
    undo.push(registerAreaPort("approvals", stand(seen, false)));
    await expect(Promise.resolve().then(() => approvalSubmitAsSystem())).rejects.toMatchObject({ code: "not_built" });
    undo.pop()?.();
    undo.push(registerAreaPort("approvals", stand(seen, true)));
    const r = await approvalSubmitAsSystem()({ organisationId: "org_demogroup", submitter: { type: "supplier_portal", id: "ptp_0000000001" }, subjectType: "bill", subjectId: "bil_0000000001", entityId: "ent_aurore01", amount: { cents: 100, currency: "EUR" } });
    expect(r.flowId).toBe("apf_0000000002");
    expect(seen).toEqual([expect.objectContaining({ submitter: { type: "supplier_portal", id: "ptp_0000000001" } })]);
  });

  it("item 9: a foreign total with no rate is submitted with amount null and the no-rate mark beside it", async () => {
    const seen: Array<Record<string, unknown>> = [];
    undo.push(registerAreaPort("approvals", stand(seen, false)));
    const session = { personId: "per_camille1" } as unknown as Parameters<AreaPorts["approvals"]["submit"]>[0]["session"];
    await areaPort("approvals").submit({ session, subjectType: "bill", subjectId: "bil_0000000002", entityId: "ent_aurore01", amount: null, noRate: { ownAmount: { cents: 120000, currency: "USD" }, rateDate: "2026-11-17" } });
    expect(seen[0]).toMatchObject({ amount: null, noRate: { ownAmount: { cents: 120000, currency: "USD" }, rateDate: "2026-11-17" } });
  });

  it("item 6: a To do provider is handed the entity chip (the caller's companies narrowed to the chip) with the session", async () => {
    const asked: Array<readonly string[] | undefined> = [];
    undo.push(registerTodoProvider("cs3-test", { rowsFor: async (input) => (asked.push(input.entityIds), []) }));
    const session = { personId: "per_camille1", entityIds: ["ent_aurore01", "ent_cobalt01"] } as unknown as Parameters<AreaPorts["approvals"]["submit"]>[0]["session"];
    const mine = todoProviders().find((p) => p.area === "cs3-test");
    await mine?.provider.rowsFor({ session, entityIds: ["ent_cobalt01"] });
    expect(asked).toEqual([["ent_cobalt01"]]);
  });

  it("svc-approvals seam 1: removalBlockers is on the approvals port (version 1's removePerson imports it directly today)", async () => {
    undo.push(registerAreaPort("approvals", { submit: async () => ({ flowId: "apf_0000000001", state: "pending" }), stateOf: async () => null, removalBlockers: async () => ({ count: 1, subjectIds: ["bill_eb5521000"] }) }));
    expect(await areaPort("approvals").removalBlockers?.({ organisationId: "org_demogroup", personId: "per_marc0001" })).toEqual({ count: 1, subjectIds: ["bill_eb5521000"] });
  });

  it("a test's stand-in replaces the registered port while it stands, and its undo puts the registered one back (merged areas register theirs at load)", async () => {
    const real: AreaPorts["notices"] = { send: async () => ({ noticeId: "ntc_real000001", created: true }) };
    const stand: AreaPorts["notices"] = { send: async () => ({ noticeId: "ntc_stand00001", created: true }) };
    undo.push(registerAreaPort("notices", real));
    expect(() => registerAreaPort("notices", stand), "a second real registration still fails loudly").toThrow(/already registered/);
    const off = registerAreaPort("notices", stand, { standIn: true });
    expect(areaPort("notices")).toBe(stand);
    off();
    expect(areaPort("notices"), "the registered port is back").toBe(real);
  });
});
