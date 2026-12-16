import { describe, expect, it } from "vitest";

/**
 * SPEC SOURCE: lane contract-v2 Done-when 3: "server/src/core/access.ts asks a registered role policy; a test
 * registers a fake policy and sees it consulted." security-roles.md: custom roles replace the fixed version 1 table,
 * so the right check asks the registered policy first and falls back to the default only when every policy abstains.
 */
type Decision = "allow" | "deny" | "abstain";
type PolicyInput = { session: unknown; status: string; action: string; loneMode: boolean };
type Policy = { name: string; decide(input: PolicyInput): Decision };
type AccessModule = {
  registerRolePolicy(p: Policy): () => void;
  requireRight(session: unknown, status: string, action: string): void;
  rolePolicies(): readonly Policy[];
};

const load = async () => (await import(new URL("../../../server/src/core/access.ts", import.meta.url).href)) as AccessModule;

const member = { personId: "per_camille01", organisationId: "org_demo01", access: { role: "member", scope: { kind: "organisation" } }, loneMode: false, entityIds: ["ent_aurore01"] };
const lead = { ...member, personId: "per_marc0001", access: { role: "finance_lead", scope: { kind: "organisation" } } };

function code(fn: () => void): string {
  try {
    fn();
    return "allowed";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}

describe("the right check asks the registered role policy", () => {
  it("V2-AC-01 a registered policy is consulted with the session, the status and the action, and its allow wins", async () => {
    const { registerRolePolicy, requireRight } = await load();
    const calls: PolicyInput[] = [];
    const off = registerRolePolicy({ name: "fake", decide: (i) => (calls.push(i), i.action === "approve_expense" ? "allow" : "abstain") });
    try {
      expect(code(() => requireRight(member, "active", "approve_expense"))).toBe("allowed");
      expect(calls.length).toBe(1);
      expect(calls[0]).toMatchObject({ status: "active", action: "approve_expense", loneMode: false });
      expect((calls[0]!.session as { personId: string }).personId).toBe("per_camille01");
    } finally {
      off();
    }
  });

  it("V2-AC-02 a policy's deny wins over the default (a finance lead refused a read the default allows)", async () => {
    const { registerRolePolicy, requireRight } = await load();
    expect(code(() => requireRight(lead, "active", "read"))).toBe("allowed");
    const off = registerRolePolicy({ name: "deny-read", decide: (i) => (i.action === "read" ? "deny" : "abstain") });
    try {
      expect(code(() => requireRight(lead, "active", "read"))).toBe("not_allowed");
    } finally {
      off();
    }
    expect(code(() => requireRight(lead, "active", "read"))).toBe("allowed");
  });

  it("V2-AC-03 with every policy abstaining, the default holds: a member may not approve an expense, a finance lead may", async () => {
    const { requireRight, rolePolicies } = await load();
    expect(rolePolicies().length).toBe(0);
    expect(code(() => requireRight(member, "active", "approve_expense"))).toBe("not_allowed");
    expect(code(() => requireRight(lead, "active", "approve_expense"))).toBe("allowed");
  });

  it("V2-AC-04 a person who is not active may do nothing, whatever a policy says", async () => {
    const { registerRolePolicy, requireRight } = await load();
    const off = registerRolePolicy({ name: "allow-all", decide: () => "allow" });
    try {
      expect(code(() => requireRight(lead, "invited", "read"))).toBe("not_allowed");
    } finally {
      off();
    }
  });

  it("V2-AC-05 an unregister removes only its own policy", async () => {
    const { registerRolePolicy, rolePolicies } = await load();
    const a = registerRolePolicy({ name: "a", decide: () => "abstain" });
    const b = registerRolePolicy({ name: "b", decide: () => "abstain" });
    a();
    expect(rolePolicies().map((p) => p.name)).toEqual(["b"]);
    b();
    expect(rolePolicies().length).toBe(0);
  });
});
