/**
 * core-seams-v3 items 1, 2, 12 and 13 (docs/CORE-SEAMS-V2.md "Core round 3"): the mail port reads mail by intake
 * address (CS-2) and carries cc; the service builds the intake job's source on it; TRAMP_ECB_LIVE and
 * TRAMP_TRUST_PROXY_HEADERS are settings. No test reaches a mailbox, the platform or the ECB.
 */
import { describe, expect, it } from "vitest";
import { createLiveMailPort, createMailSink } from "../../src/adapters/mail/index.js";
import type { ToolCall } from "../../src/adapters/mail/nexus-transport.js";
import { intakeMailSource } from "../../src/areas/intake/mail-source.js";
import { buildPorts } from "../../src/ports/build.js";
import { makeClock } from "../../src/ports/clock.js";
import { readEnv } from "../../src/ports/index.js";
import type { MailPort } from "../../src/ports/index.js";

const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
const PDF = { fileName: "EB-1.pdf", contentType: "application/pdf", bytes: new Uint8Array([1, 2, 3]) };
type Sink = MailPort & { deliverForTest(m: Record<string, unknown>): Promise<void> };

describe("CS3-MAIL listByAddress (CS-2): the mail that reached one intake address", () => {
  it("the sink: a plus address lands in its mailbox; each route keeps only its own mail, with every field of section 6", async () => {
    const sink = createMailSink(makeClock(env)) as unknown as Sink;
    await sink.deliverForTest({ to: "aurore+bills@centres-example.test", from: "billing@elec-benelux.example", subject: "Invoice EB-1", attachment: PDF, cc: ["marc@centres-example.test"] });
    await sink.deliverForTest({ to: "aurore@centres-example.test", from: "x@y.example", subject: "[contract] renewal", labels: ["Contracts"], authenticationResults: "mx; spf=fail" });
    const list = (route: "plus_address" | "alias" | "label" | "subject_tag", value: string, since = "2026-11-17") => sink.listByAddress({ mailbox: "Aurore@centres-example.test", route, value, since });
    const bills = await list("plus_address", "aurore+bills@centres-example.test");
    expect(bills.map((m) => m.subject)).toEqual(["Invoice EB-1"]);
    expect(bills[0]).toMatchObject({ to: ["aurore+bills@centres-example.test"], cc: ["marc@centres-example.test"], labels: [], inReplyTo: null, authenticationResults: expect.stringContaining("spf=pass") });
    expect(bills[0]?.attachments).toEqual([PDF]);
    expect((await list("label", "contracts")).map((m) => m.subject)).toEqual(["[contract] renewal"]);
    expect((await list("subject_tag", "[contract]")).map((m) => m.authenticationResults)).toEqual(["mx; spf=fail"]);
    expect(await list("alias", "factures@centres-example.test"), "an address nobody wrote to").toEqual([]);
    await sink.deliverForTest({ to: "factures-aurore@centres-example.test", from: "billing@elec-benelux.example", subject: "Invoice EB-3" });
    expect((await list("alias", "factures-aurore@centres-example.test")).map((m) => m.subject), "an alias of the mailbox: found from the mailbox").toEqual(["Invoice EB-3"]);
    expect(await list("plus_address", "aurore+bills@centres-example.test", "2026-11-18"), "since a later day").toEqual([]);
  });

  it("the service wires the intake job's source on the port it builds: the job reads what reached the port's sink", async () => {
    const ports = buildPorts(env);
    const source = intakeMailSource();
    expect(source.describe().state).toBe("sink");
    await (ports.mail as unknown as Sink).deliverForTest({ to: "aurore+bills@centres-example.test", from: "billing@elec-benelux.example", subject: "Invoice EB-2", attachment: PDF });
    const read = await source.execute({ mailbox: "aurore@centres-example.test", route: "plus_address", routeValue: null, address: "aurore+bills@centres-example.test", since: "2026-11-17" });
    expect(read.map((m) => [m.subject, m.from])).toEqual([["Invoice EB-2", "billing@elec-benelux.example"]]);
  });

  it("the live adapter searches the recipient address read only, and maps to and cc from the answer", async () => {
    const calls: ToolCall[] = [];
    const header = { id: "m1", receivedDateTime: "2026-11-17T08:00:00Z", hasAttachments: true, subject: "Invoice", from: { emailAddress: { address: "billing@elec-benelux.example" } }, toRecipients: [{ emailAddress: { address: "aurore+bills@centres-example.test" } }], ccRecipients: [] };
    const port = createLiveMailPort({ TRAMP_MAIL_LIVE: "yes" }, {
      directory: { execute: async () => ({ provider: "outlook", credentialId: "cred_1", sharedMailboxUserId: null }) },
      log: () => undefined,
      transport: { execute: async (c) => (calls.push(c), { ok: true, value: c.action.endsWith("find-email") ? { value: [header] } : { attachments: [] } }) },
    });
    const found = await port.listByAddress({ mailbox: "aurore@centres-example.test", route: "plus_address", value: "aurore+bills@centres-example.test", since: "2026-11-17" });
    expect(found.map((m) => m.to)).toEqual([["aurore+bills@centres-example.test"]]);
    expect(calls.map((c) => c.action)).toEqual(["microsoft_outlook-find-email", "microsoft_outlook-get-message"]);
    expect(calls[0]?.input.search).toBe("recipients:aurore+bills@centres-example.test");
    await expect(port.listByAddress({ mailbox: "aurore@centres-example.test", route: "subject_tag", value: 'x" OR from:*', since: "2026-11-17" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("CS3-CC the mail carries cc", () => {
  it("the sink records one message with its cc, and refuses a cc that is not an address", async () => {
    const sink = createMailSink(makeClock(env));
    await sink.send({ from: "aurore@centres-example.test", to: "a@supplier.example", cc: ["b@supplier.example", "c@supplier.example"], subject: "Hello", body: "x", attachments: [] });
    expect((await sink.sent()).map((m) => [m.to, m.cc])).toEqual([["a@supplier.example", ["b@supplier.example", "c@supplier.example"]]]);
    expect(sink.messages()[0]?.cc).toEqual(["b@supplier.example", "c@supplier.example"]);
    await expect(sink.send({ from: "aurore@centres-example.test", to: "a@supplier.example", cc: ["nope"], subject: "Hello", body: "x", attachments: [] })).rejects.toMatchObject({ code: "invalid" });
  });
  it("the live adapter sends ONE message carrying the cc", async () => {
    const calls: ToolCall[] = [];
    const port = createLiveMailPort({ TRAMP_MAIL_LIVE: "yes" }, {
      directory: { execute: async () => ({ provider: "gmail", credentialId: "cred_1", sharedMailboxUserId: null }) },
      log: () => undefined,
      transport: { execute: async (c) => (calls.push(c), { ok: true, value: { id: "g1" } }) },
    });
    await port.send({ from: "aurore@centres-example.test", to: "a@supplier.example", cc: ["b@supplier.example"], subject: "Hello", body: "x", attachments: [] });
    expect(calls.map((c) => [c.action, c.input.to, c.input.cc])).toEqual([["gmail-send-email", ["a@supplier.example"], ["b@supplier.example"]]]);
  });
});

describe("CS3-ENV TRAMP_ECB_LIVE and TRAMP_TRUST_PROXY_HEADERS", () => {
  it("both default to no and take only yes or no", () => {
    expect([env.TRAMP_ECB_LIVE, env.TRAMP_TRUST_PROXY_HEADERS]).toEqual(["no", "no"]);
    expect(readEnv({ TRAMP_ECB_LIVE: "yes", TRAMP_TRUST_PROXY_HEADERS: "yes" })).toMatchObject({ TRAMP_ECB_LIVE: "yes", TRAMP_TRUST_PROXY_HEADERS: "yes" });
    expect(() => readEnv({ TRAMP_TRUST_PROXY_HEADERS: "true" })).toThrow(/TRAMP_TRUST_PROXY_HEADERS/);
    expect(() => readEnv({ TRAMP_ECB_LIVE: "1" })).toThrow(/TRAMP_ECB_LIVE/);
  });
  it("the ECB port is the fake unless TRAMP_ECB_LIVE=yes (nothing is called here)", () => {
    const fake = buildPorts(env).ecb as unknown as { recorded?: unknown };
    const live = buildPorts(readEnv({ ...env, TRAMP_ECB_LIVE: "yes" } as unknown as NodeJS.ProcessEnv)).ecb as unknown as { recorded?: unknown };
    expect(typeof fake.recorded, "fake: records each request").toBe("function");
    expect(live.recorded, "live: the public feed adapter has no recorder").toBeUndefined();
  });
});
