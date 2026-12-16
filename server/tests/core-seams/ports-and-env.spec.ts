/**
 * core-seams-v2: the version 2 outside ports in fake mode, the new settings, the order of role policies, the secret
 * key list of the event log. Each was red on f972fb6 or by a mutation (docs/lanes/core-seams-v2.md).
 */
import { afterEach, describe, expect, it } from "vitest";
import { registerRolePolicy, requireRight } from "../../src/core/access.js";
import { buildPorts } from "../../src/ports/build.js";
import { readEnv } from "../../src/ports/index.js";
import type { AccountingPort, AiPort, EcbPort, IpPlacePort, PeppolPort, Session } from "../../src/ports/index.js";

const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
interface Fakes {
  accounting: Required<AccountingPort>;
  ai: Required<AiPort>;
  peppol: Required<PeppolPort>;
  ecb: Required<EcbPort>;
  ipPlace: IpPlacePort;
}
/** The version 2 outside ports of a fresh buildPorts, with their fake hooks (a missing one fails the test below). */
const fakes = (): Fakes => buildPorts(env) as unknown as Fakes;

describe("CS-FAKES the version 2 outside ports exist in fake mode, with the test hooks the money tests drive", () => {
  it("accounting: a push is recorded as an entry; crashAfterNextPush, setRemoteSupplier and deleteEntry drive the fake", async () => {
    const acc = fakes().accounting;
    const one = { subjectType: "bill", subjectId: "bil_0123456789", lines: [] };
    const two = { subjectType: "bill", subjectId: "bil_1123456789", lines: [] };
    expect(await acc.push(one)).toEqual({ remoteId: "fake-acc-1" });
    await acc.crashAfterNextPush();
    await expect(acc.push(two)).rejects.toThrow(/crash/);
    expect(await acc.entries(), "the crashed push still reached the software").toEqual([{ ...one, id: "fake-acc-1" }, { ...two, id: "fake-acc-2" }]);
    expect(await acc.recorded()).toEqual([{ call: "push", entry: one }, { call: "push", entry: two }]);
    await acc.deleteEntry("fake-acc-1");
    expect(await acc.entries()).toEqual([{ ...two, id: "fake-acc-2" }]);
    await acc.setRemoteSupplier({ remoteId: "R-1", name: "Delvaux", iban: "BE62 5100 0754 7061" });
    expect(await acc.remoteSuppliers()).toEqual([{ remoteId: "R-1", name: "Delvaux", iban: "BE62 5100 0754 7061" }]);
  });
  it("ai: answerWith queues the next answer; recorded() lists every call; with nothing queued the fake answers needs_ai_key", async () => {
    const ai = fakes().ai;
    await ai.answerWith({ text: "6150" });
    expect(await ai.complete({ kind: "coding", prompt: { line: "x" } })).toMatchObject({ text: "6150" });
    await expect(ai.complete({ kind: "coding", prompt: {} })).rejects.toThrow(/AI key/);
    expect(await ai.recorded()).toEqual([{ kind: "coding", prompt: { line: "x" } }, { kind: "coding", prompt: {} }]);
  });
  it("peppol and ecb record what they are asked; ipPlace answers an unknown place", async () => {
    const { peppol, ecb, ipPlace } = fakes();
    expect(await peppol.send({ documentId: "inv_0123456789", to: "0123456789" })).toEqual({ messageId: "fake-peppol-1" });
    expect(await peppol.recorded()).toEqual([{ documentId: "inv_0123456789", to: "0123456789" }]);
    expect(await ecb.ratesOn({ date: "2026-11-17", currencies: ["USD"] })).toEqual([]);
    expect(await ecb.recorded()).toEqual([{ date: "2026-11-17", currencies: ["USD"] }]);
    expect(await ipPlace.placeOf("203.0.113.9")).toEqual({ place: null, network: null });
  });
});

describe("CS-ENV the secret key and the sign-in providers are settings, never process.env reads in an area", () => {
  it("TRAMP_SECRET_KEY: absent is allowed; shorter than 32 characters is refused at start", () => {
    expect(readEnv({}).TRAMP_SECRET_KEY).toBeUndefined();
    expect(() => readEnv({ TRAMP_SECRET_KEY: "short" })).toThrow();
    expect(readEnv({ TRAMP_SECRET_KEY: "k".repeat(32) }).TRAMP_SECRET_KEY).toHaveLength(32);
  });
  it("the Google and Microsoft sign-in settings: a client id and the PATH of its secret file", () => {
    const e = readEnv({ TRAMP_GOOGLE_CLIENT_ID: "g-id", TRAMP_GOOGLE_CLIENT_SECRET_FILE: "/home/x/.tramp-secrets/g", TRAMP_MICROSOFT_CLIENT_ID: "m-id", TRAMP_MICROSOFT_CLIENT_SECRET_FILE: "/home/x/.tramp-secrets/m" });
    expect([e.TRAMP_GOOGLE_CLIENT_ID, e.TRAMP_GOOGLE_CLIENT_SECRET_FILE, e.TRAMP_MICROSOFT_CLIENT_ID, e.TRAMP_MICROSOFT_CLIENT_SECRET_FILE]).toEqual(["g-id", "/home/x/.tramp-secrets/g", "m-id", "/home/x/.tramp-secrets/m"]);
  });
});

describe("CS-POLICY role policies run in their declared order (custom roles first, area defaults last)", () => {
  const undo: Array<() => void> = [];
  afterEach(() => {
    while (undo.length > 0) undo.pop()?.();
  });
  const member = { personId: "per_0123456789", organisationId: "org_0123456789", access: { role: "member", scope: { kind: "organisation" } }, loneMode: false, entityIds: [] } as unknown as Session;
  it("a later-registered policy with a lower order decides first", () => {
    undo.push(registerRolePolicy({ name: "area-default", order: 100, decide: ({ action }) => (action === "read_reports" ? "allow" : "abstain") }));
    expect(() => requireRight(member, "active", "read_reports")).not.toThrow();
    undo.push(registerRolePolicy({ name: "custom-roles", order: -100, decide: ({ action }) => (action === "read_reports" ? "deny" : "abstain") }));
    expect(() => requireRight(member, "active", "read_reports")).toThrow(/custom-roles/);
  });
});

describe("CS-EVENTLOG the key list: which keys and values are secrets (appendEvent's own test: calls-records.spec.ts)", () => {
  it("each key of the list, in any spelling, and any 'Bearer ' string are masked at any depth; other keys, short secrets and nulls as said", async () => {
    const { maskSecrets } = await import("../../src/core/event-extended.js");
    const secret = "s-0123456789-WXYZ";
    const keys = ["Authorization", "set-cookie", "password", "clientSecret", "accessToken", "x-api-key", "api_key", "privateKey", "credentials", "seedPhrase", "otp", "pin"];
    expect(maskSecrets(Object.fromEntries(keys.map((k) => [k, secret])))).toEqual(Object.fromEntries(keys.map((k) => [k, "***WXYZ"])));
    expect(maskSecrets({ name: "Slack", short: { password: "abc" }, list: [{ header: "Bearer abcdefgh1234" }], spinner: "on", password: null })).toEqual({ name: "Slack", short: { password: "***" }, list: [{ header: "***1234" }], spinner: "on", password: null });
  });
});
