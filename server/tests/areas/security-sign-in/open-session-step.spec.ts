/**
 * svc-security-sign-in, F5: the email-code sign-in fails CLOSED. With no sign-in step registered, or a step that
 * throws, POST /v1/auth/session opens no session (server/src/usecases/open-session.ts stepDecision). No database:
 * the decision is checked on its own. Shown red by a mutation of the rule.
 */
import { describe, expect, it } from "vitest";
import type { UseCaseContext } from "../../../src/ports/index.js";
import { stepDecision } from "../../../src/usecases/open-session.js";

const input = { ctx: { session: null } as unknown as UseCaseContext, db: null, personId: "per_ssomarc001", method: "email_code" as const, deviceToken: null, ip: "127.0.0.1" };

describe("security sign-in: the email-code sign-in fails closed", () => {
  it("F5 with no sign-in step registered, the sign-in is refused (not_allowed), never opened", async () => {
    await expect(stepDecision(undefined, input)).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("F5 a sign-in step that throws refuses the sign-in", async () => {
    const broken = { decide: async () => Promise.reject(new Error("the risk check failed")) };
    await expect(stepDecision(broken, input)).rejects.toThrow("the risk check failed");
  });

  it("F5 a registered step's answer is used as it is", async () => {
    const asks = { decide: async () => ({ kind: "second_step" as const, pendingToken: "p".repeat(32), methods: ["authenticator"] }) };
    await expect(stepDecision(asks, input)).resolves.toMatchObject({ kind: "second_step" });
  });
});
