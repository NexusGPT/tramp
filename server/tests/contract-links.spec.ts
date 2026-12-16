import { Connection, MATCHING_RUN_DAYS, WINDOW_DAYS_AFTER, WINDOW_DAYS_BEFORE, paymentInWindow } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import { directoryOf, platformLinkOf } from "../src/ports/index.js";

/** Platform links (delta 12) and the wiring of the second pass (deltas 6, 7, 10, 13, 14, 17). */
describe("each link names its own platform credential, never a fallback (delta 12)", () => {
  const link = (over: Partial<Connection>): Connection =>
    Connection.parse({ id: "con_auroremb1", entityId: "ent_aurore01", kind: "mailbox", provider: "outlook", state: "connected", accessEndsOn: null, lastReadAt: null, label: "aurore@", nexusCredentialId: "cred_outlook_aurore", ...over });

  it("CT-080 a usable link is connected AND names its credential; anything else is no link", () => {
    expect(platformLinkOf(link({}))).toEqual({ provider: "outlook", credentialId: "cred_outlook_aurore", sharedMailboxUserId: null });
    expect(platformLinkOf(link({ nexusCredentialId: null }))).toBeNull();
    expect(platformLinkOf(link({ state: "expired" }))).toBeNull();
    expect(platformLinkOf(link({ state: "not_available" }))).toBeNull();
  });

  it("CT-081 the directory answers a mailbox only with ITS link: another mailbox's credential is never lent", async () => {
    const other = link({ id: "con_cobaltmb1", entityId: "ent_cobalt01", nexusCredentialId: "cred_outlook_cobalt" });
    const dir = directoryOf([
      { connection: link({ nexusCredentialId: null }), entityMailbox: "aurore@centres-example.test" },
      { connection: other, entityMailbox: "cobalt@centres-example.test" },
    ]);
    expect(await dir.mailbox("Aurore@Centres-Example.test")).toBeNull();
    expect((await dir.mailbox("cobalt@centres-example.test"))?.credentialId).toBe("cred_outlook_cobalt");
    const bank = link({ id: "con_aurorebk1", kind: "bank", provider: "bnp_paribas_fortis", label: "BE12 •••• 2204", nexusCredentialId: "cred_mybanx_aurore", bankAccountIban: "BE12 3456 7890 2204" });
    const banks = directoryOf([{ connection: bank, entityMailbox: null }]);
    expect((await banks.bankAccount("BE12345678902204"))?.credentialId).toBe("cred_mybanx_aurore");
    expect(await banks.bankAccount("BE62 5100 0754 7060")).toBeNull();
  });

  it("CT-082 wired: a live mail port with a mailbox the directory does not know refuses; with its link it names that credential", async () => {
    const calls: string[] = [];
    const fetchSpy: typeof fetch = async (_url, init) => {
      calls.push(String(init?.body));
      return new Response(JSON.stringify({ success: true, result: { value: [] } }), { status: 200 });
    };
    const original = globalThis.fetch;
    globalThis.fetch = fetchSpy;
    try {
      const live = readEnv({ TRAMP_MAIL_LIVE: "yes", NEXUS_API_KEY: "test-placeholder-not-a-key", NEXUS_BASE_URL: "http://127.0.0.1:9" });
      const none = buildPorts(live);
      await expect(none.mail.searchBySupplierDomain({ mailbox: "aurore@centres-example.test", domain: "garagenordique.test", since: "2026-10-01" })).rejects.toMatchObject({ code: "upstream_down" });
      expect(calls).toEqual([]);
      const wired = buildPorts(live, { connections: directoryOf([{ connection: link({}), entityMailbox: "aurore@centres-example.test" }]) });
      await wired.mail.searchBySupplierDomain({ mailbox: "aurore@centres-example.test", domain: "garagenordique.test", since: "2026-10-01" }).catch(() => undefined);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every((b) => (JSON.parse(b) as { credentialId: string }).credentialId === "cred_outlook_aurore")).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("settings and wiring of the second pass (deltas 6, 10, 14, 17)", () => {
  it("CT-083 the reader's platform route is live once TRAMP_READER_TASK_ID names its task; missing without it", () => {
    const withTask = buildPorts(readEnv({ TRAMP_READER_MODE: "nexus", NEXUS_API_KEY: "test-placeholder-not-a-key", TRAMP_READER_TASK_ID: "task_reader01" }));
    expect(withTask.reader.describe().state).toBe("live");
    const without = buildPorts(readEnv({ TRAMP_READER_MODE: "nexus", NEXUS_API_KEY: "test-placeholder-not-a-key" }));
    expect(without.reader.describe().state).toBe("missing");
  });

  it("CT-084 the bank's platform route takes NEXUS_MYBANX_TOOL_ID: the first call goes straight to that tool, no search by name", async () => {
    const urls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      const ports = buildPorts(readEnv({ TRAMP_BANK_MODE: "nexus", NEXUS_API_KEY: "test-placeholder-not-a-key", NEXUS_BASE_URL: "http://127.0.0.1:9", NEXUS_MYBANX_TOOL_ID: "tool_mybanx01" }));
      await ports.bank.listMovements({ iban: "BE12 3456 7890 2204", since: "2026-10-01" }).catch(() => undefined);
      expect(urls[0]).toBe("http://127.0.0.1:9/api/public/v1/tools/tool_mybanx01/execute");
      expect(urls.some((u) => u.includes("external-tools"))).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("CT-085 one platform door: both adapters' old import paths are the shared module's functions; 120 s and the default address are written once", async () => {
    const shared = await import("../src/adapters/nexus/index.js");
    const mail = await import("../src/adapters/mail/nexus-transport.js");
    const bank = await import("../src/adapters/bank/nexus-client.js");
    expect(mail.createNexusTransport).toBe(shared.createNexusTransport);
    expect(bank.executeAction).toBe(shared.executeAction);
    expect([shared.PLATFORM_CALL_TIMEOUT_MS, shared.NEXUS_DEFAULT_BASE_URL]).toEqual([120_000, "https://api.nexusgpt.io"]);
  });

  it("CT-086 one date window: the document check and the matching rules read the contract's values; a run reads C28 + C30 days", async () => {
    const check = await import("../src/domain/document-check/window.js");
    const matching = await import("../src/domain/matching/constants.js");
    expect(check.paymentInWindow).toBe(paymentInWindow);
    expect([matching.MATCHING.WINDOW_DAYS_BEFORE, matching.MATCHING.WINDOW_DAYS_AFTER]).toEqual([WINDOW_DAYS_BEFORE, WINDOW_DAYS_AFTER]);
    expect(MATCHING_RUN_DAYS).toBe(matching.MATCHING.WINDOW_DAYS_AFTER + matching.MATCHING.PAID_TWICE_WINDOW_DAYS);
  });

});
