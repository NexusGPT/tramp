/**
 * svc-notices, the pure rules (no database): channel choice and fallback (rules 7.4 to 7.7, NOTE-04, NOTE-42), the
 * signed tokens (rule 7.9, NOTE-06) and Slack's signature (section 9). Ids SVC-NOTICES-040 to SVC-NOTICES-059.
 */
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { kindOf } from "../../../src/areas/notices/domain/catalogue.js";
import { channelsFor, effectivePreferences, groupsForRole } from "../../../src/areas/notices/domain/preferences.js";
import { sign, slackSignatureValid, verify } from "../../../src/areas/notices/domain/tokens.js";

const reach = { push: "phone", email: "a@x.example", slack: "U1", teams: null, google_chat: null };
const states = (v: ReturnType<typeof channelsFor>) => Object.fromEntries(v.map((x) => [x.channel, x.state]));

describe("svc-notices domain", () => {
  it("SVC-NOTICES-040 NOTE-04 with Slack off for the organisation, a notice files Slack as skipped_org_off and keeps push", () => {
    const v = channelsFor({ kind: kindOf("document_missing"), prefs: [], orgOff: ["slack"], targets: reach });
    expect(states(v)).toMatchObject({ push: "queued", slack: "skipped_org_off" });
  });

  it("SVC-NOTICES-041 NOTE-42 a person with no phone and no chat link gets the notice by email, even with email off for the group", () => {
    const v = channelsFor({ kind: kindOf("document_missing"), prefs: [], orgOff: [], targets: { email: "a@x.example", push: null, slack: null, teams: null, google_chat: null } });
    expect(v.filter((x) => x.state === "queued").map((x) => x.channel)).toEqual(["email"]);
  });

  it("SVC-NOTICES-042 a mandatory kind ignores the person's choice and goes by email at least, even with email off for the organisation", () => {
    const v = channelsFor({ kind: kindOf("sign_in_alert"), prefs: [{ group: "security", channel: "email", on: false, rhythm: "immediate" }], orgOff: ["email"], targets: reach });
    expect(states(v)["email"]).toBe("queued");
  });

  it("SVC-NOTICES-043 NOTE-08 a group on a weekly rhythm holds the channel delivery for the digest", () => {
    const v = channelsFor({ kind: kindOf("document_missing"), prefs: [{ group: "personal", channel: "slack", on: true, rhythm: "weekly" }], orgOff: [], targets: reach });
    expect(states(v)["slack"]).toBe("held_for_digest");
  });

  it("SVC-NOTICES-044 rule 7.3 a member sees no Company activity group; a finance lead sees all five", () => {
    expect(groupsForRole({ role: "member" })).not.toContain("company");
    expect(groupsForRole({ role: "finance_lead" })).toHaveLength(5);
    expect(effectivePreferences({ role: "member" }, []).some((p) => p.group === "company")).toBe(false);
  });

  it("SVC-NOTICES-045 a link token never passes as an unsubscribe token, and a changed byte fails", () => {
    const secret = "k".repeat(40);
    const link = sign(secret, "link", ["ntc_abcdefghijklmnopqrst"]);
    expect(verify(secret, "link", link, 1)).toEqual(["ntc_abcdefghijklmnopqrst"]);
    expect(verify(secret, "unsubscribe", link, 1)).toBeNull();
    expect(verify(secret, "link", `${link.slice(0, -2)}xx`, 1)).toBeNull();
    expect(verify("o".repeat(40), "link", link, 1)).toBeNull();
    const longest = sign(secret, "unsubscribe", [`per_${"z".repeat(40)}`, "approvals_bills", "google_chat"]);
    expect(longest.length, "under Fastify's 100-character path parameter").toBeLessThanOrEqual(100);
  });

  it("SVC-NOTICES-046 Slack's signature: right secret and fresh time pass; a wrong secret or a time 6 minutes old fails", () => {
    const body = '{"type":"event_callback"}';
    const sig = (secret: string, ts: number) => `v0=${createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex")}`;
    const now = 1_800_000_000;
    const base = { secret: "s".repeat(32), rawBody: body, nowSeconds: now, maxAgeSeconds: 300 };
    expect(slackSignatureValid({ ...base, timestamp: String(now), signature: sig("s".repeat(32), now) })).toBe(true);
    expect(slackSignatureValid({ ...base, timestamp: String(now), signature: sig("w".repeat(32), now) })).toBe(false);
    expect(slackSignatureValid({ ...base, timestamp: String(now - 360), signature: sig("s".repeat(32), now - 360) })).toBe(false);
  });
});
