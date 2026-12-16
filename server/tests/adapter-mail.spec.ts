import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLiveMailPort, createMailPort, createMailSink } from "../src/adapters/mail/index.js";
import type { MailboxDirectory, MailSink } from "../src/adapters/mail/index.js";
import { GMAIL_TOOL_ID, gmailSearchCall } from "../src/adapters/mail/gmail.js";
import type { ToolCall, ToolTransport } from "../src/adapters/mail/nexus-transport.js";
import { OUTLOOK_TOOL_ID, outlookHeaders } from "../src/adapters/mail/outlook.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { ApiFailure, readEnv } from "../src/ports/index.js";

/**
 * SPEC SOURCE: lane adapter-mail acceptance (docs/lane-dag.json) · PRD R-002 (search a centre mailbox by supplier
 * email domain), R-010 (no supplier email without the person's tap) · docs/DIGEST.md trap 1 (no real email, ever).
 * The recorded answers (src/adapters/mail/recorded/) keep the key structure of the platform's answers of
 * 14 Dec 2026 with invented values. No test reaches the platform or a mailbox: the live path talks to a fake
 * transport or to a local HTTP server on 127.0.0.1.
 */
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../src/adapters/mail/recorded/${name}.json`, import.meta.url)), "utf8"));
const FIND = recorded("outlook-find-email");
const GET = recorded("outlook-get-message");
const resultOf = (envelope: unknown): unknown => (envelope as { result: unknown }).result;

const MAILBOX = "aurore@centres-example.test";
const DOMAIN = "garagenordique.test";
const LINKED: MailboxDirectory = {
  execute: async (m) => (m === MAILBOX ? { provider: "outlook", credentialId: "cred_outlook_aurore", sharedMailboxUserId: null } : null),
};

/** Answers like the platform from the recorded files; records every call it got. */
function fakeOutlook(): { transport: ToolTransport; calls: ToolCall[] } {
  const calls: ToolCall[] = [];
  return {
    calls,
    transport: {
      async execute(call) {
        calls.push(call);
        if (call.action === "microsoft_outlook-find-email") return { ok: true, value: resultOf(FIND) };
        if (call.action === "microsoft_outlook-get-message") return { ok: true, value: resultOf(GET) };
        return { ok: true, value: { id: "sent-by-fake" } };
      },
    },
  };
}

const live = (transport: ToolTransport, log: (l: string) => void = () => undefined) =>
  createLiveMailPort({ TRAMP_MAIL_LIVE: "yes" }, { transport, directory: LINKED, log });

async function failureOf(promise: Promise<unknown>): Promise<ApiFailure> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ApiFailure);
  return error as ApiFailure;
}

afterEach(() => vi.restoreAllMocks());

describe("adapter-mail: the default is a sink", () => {
  it("MAIL-001 default settings give the sink: a send is stored, nothing leaves (zero network calls)", async () => {
    const network = vi.spyOn(globalThis, "fetch");
    const port = createMailPort(readEnv({ TRAMP_TODAY: "2026-11-17" }));
    expect(port.describe().state).toBe("sink");
    const bytes = new TextEncoder().encode("%PDF-1.4 expected document");
    const answer = await port.send({ from: MAILBOX, to: "invoices@garagenordique.test", subject: "Invoice for your payment of 17 Oct", body: "Hello", attachments: [{ fileName: "expected.pdf", contentType: "application/pdf", bytes }] });
    expect(answer.messageId).toBe("sink_1");
    await port.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
    expect(network).not.toHaveBeenCalled();
    const sent = await port.sent();
    expect(sent).toEqual([{ from: MAILBOX, to: "invoices@garagenordique.test", subject: "Invoice for your payment of 17 Oct", at: expect.stringMatching(/^2026-11-17T\d{2}:\d{2}:\d{2}\+01:00$/) }]);
    expect((port as MailSink).messages()[0]?.attachments[0]?.bytes).toEqual(bytes);
  });

  it("MAIL-002 the wired service port is the sink, with no platform key and WITH one", () => {
    expect(buildPorts(readEnv({})).mail.describe().state).toBe("sink");
    const keyed = readEnv({ NEXUS_API_KEY: "nxs_test_not_a_key", NEXUS_BASE_URL: "http://127.0.0.1:9" });
    expect(createMailPort(keyed).describe().state).toBe("sink");
  });

  it("MAIL-003 the sink refuses a bad address and an empty subject, and stores nothing then", async () => {
    const sink = createMailSink(makeClock({ TRAMP_TODAY: "2026-11-17" }));
    expect((await failureOf(sink.send({ from: MAILBOX, to: "not-an-address", subject: "x", body: "", attachments: [] }))).code).toBe("invalid");
    expect((await failureOf(sink.send({ from: MAILBOX, to: "a@b-mail.test", subject: "  ", body: "", attachments: [] }))).code).toBe("invalid");
    expect(await sink.sent()).toEqual([]);
  });

  it("MAIL-004 a sink search returns only mail of the supplier domain since the date, never a lookalike", async () => {
    const sink = createMailSink(makeClock({ TRAMP_TODAY: "2026-11-17" }));
    const mail = (from: string, receivedAt: string) => ({ messageId: from + receivedAt, from, subject: "Facture", receivedAt, attachments: [] });
    sink.deliver(MAILBOX, mail("invoices@garagenordique.test", "2026-11-16T09:05:12+01:00"));
    sink.deliver(MAILBOX, mail("billing@notgaragenordique.test", "2026-11-16T09:05:12+01:00"));
    sink.deliver(MAILBOX, mail("invoices@garagenordique.test", "2026-10-31T23:59:00+01:00"));
    sink.deliver("other@centres-example.test", mail("invoices@garagenordique.test", "2026-11-16T09:05:12+01:00"));
    const found = await sink.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
    expect(found.map((m) => [m.from, m.receivedAt])).toEqual([["invoices@garagenordique.test", "2026-11-16T09:05:12+01:00"]]);
  });
});

describe("adapter-mail: the live adapter starts only with TRAMP_MAIL_LIVE=yes", () => {
  it("MAIL-010 refuses to start with 'no', and the test environment itself says 'no'", () => {
    const { transport, calls } = fakeOutlook();
    expect(() => createLiveMailPort({ TRAMP_MAIL_LIVE: "no" }, { transport, directory: LINKED, log: () => undefined })).toThrow(/refused to start/);
    expect(readEnv(process.env).TRAMP_MAIL_LIVE).toBe("no");
    expect(readEnv({}).TRAMP_MAIL_LIVE).toBe("no");
    expect(calls).toEqual([]);
  });

  it("MAIL-011 only the exact word 'yes' switches it on: 'true', 'YES' and '1' stop the boot", () => {
    for (const value of ["true", "YES", "1", "on"]) expect(() => readEnv({ TRAMP_MAIL_LIVE: value })).toThrow(/TRAMP_MAIL_LIVE/);
  });

  it("MAIL-012 'yes' without a platform key boots and reports 'missing'; its calls answer upstream_down", async () => {
    const port = createMailPort(readEnv({ TRAMP_MAIL_LIVE: "yes" }));
    expect(port.describe().state).toBe("missing");
    expect((await failureOf(port.send({ from: MAILBOX, to: "a@b-mail.test", subject: "s", body: "", attachments: [] }))).code).toBe("upstream_down");
  });
});

describe("adapter-mail: search by supplier domain maps a recorded Outlook result to documents", () => {
  it("MAIL-020 the recorded answer becomes one found mail with its PDF; lookalike, old and attachment-less mail are dropped", async () => {
    const { transport, calls } = fakeOutlook();
    const found = await live(transport).searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
    expect(found).toHaveLength(1);
    const mail = found[0];
    expect(mail?.messageId).toBe("AAMkAGinventedmessage0001garagenordique");
    expect(mail?.from).toBe("invoices@garagenordique.test");
    expect(mail?.subject).toBe("Facture F-2026-1042 Garage Nordique");
    expect(mail?.receivedAt).toBe("2026-11-16T09:05:12+01:00");
    expect(mail?.attachments.map((a) => [a.fileName, a.contentType])).toEqual([["F-2026-1042.pdf", "application/pdf"]]);
    expect(Buffer.from(mail?.attachments[0]?.bytes ?? []).toString("latin1").startsWith("%PDF-1.4")).toBe(true);
    expect(calls.filter((c) => c.action === "microsoft_outlook-get-message").map((c) => c.input.messageId)).toEqual(["AAMkAGinventedmessage0001garagenordique"]);
  });

  it("MAIL-021 tramp reads the sender and the subject only: the search names no body field, the body never comes out", async () => {
    const { transport, calls } = fakeOutlook();
    const found = await live(transport).searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
    const search = calls[0];
    expect(search?.toolId).toBe(OUTLOOK_TOOL_ID);
    expect(search?.credentialId).toBe("cred_outlook_aurore");
    expect(search?.input.search).toBe("from:garagenordique.test");
    expect(String(search?.input.select).split(",")).toEqual(["id", "receivedDateTime", "hasAttachments", "subject", "from"]);
    expect(JSON.stringify(found, (_k, v: unknown) => (v instanceof Uint8Array ? "<bytes>" : v))).not.toMatch(/SECRET-BODY|bodyPreview/);
  });

  it("MAIL-022 the three answer shapes of find-email (list, {value}, {count, emails}) read the same", () => {
    const emails = (resultOf(FIND) as { emails: unknown[] }).emails;
    const shapes = [emails, { value: emails }, { count: 0, emails }];
    for (const shape of shapes) expect(outlookHeaders(shape)?.map((h) => h.id)).toEqual(emails.map((e) => (e as { id: string }).id));
    expect(outlookHeaders({ unexpected: true })).toBeNull();
  });

  it("MAIL-023 a domain that could change the query is refused before any call", async () => {
    const { transport, calls } = fakeOutlook();
    for (const domain of ["garagenordique.test OR subject:x", "garagenordique.test\"", "x", ""]) {
      expect((await failureOf(live(transport).searchBySupplierDomain({ mailbox: MAILBOX, domain, since: "2026-11-01" }))).code).toBe("invalid");
    }
    expect(calls).toEqual([]);
  });

  it("MAIL-024 a mailbox with no connection is refused, never searched through some default account", async () => {
    const { transport, calls } = fakeOutlook();
    const failure = await failureOf(live(transport).searchBySupplierDomain({ mailbox: "unknown@centres-example.test", domain: DOMAIN, since: "2026-11-01" }));
    expect(failure.code).toBe("upstream_down");
    expect(calls).toEqual([]);
  });

  it("MAIL-025 an answer of unknown shape is upstream_down with the shape in the log", async () => {
    const lines: string[] = [];
    const port = live({ execute: async () => ({ ok: true, value: { surprise: 1 } }) }, (l) => lines.push(l));
    expect((await failureOf(port.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" }))).code).toBe("upstream_down");
    expect(lines.join("\n")).toContain("surprise");
  });
});

describe("adapter-mail: the real HTTP path, against a local server playing the platform", () => {
  type Seen = { method: string; url: string; apiKey: string | undefined; body: { action: string; credentialId: string; input: Record<string, unknown> } };
  async function platform(answer: (body: Seen["body"]) => { status: number; json: unknown }) {
    const seen: Seen[] = [];
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString("utf8")));
      req.on("end", () => {
        const body = JSON.parse(raw) as Seen["body"];
        seen.push({ method: req.method ?? "", url: req.url ?? "", apiKey: req.headers["api-key"] as string | undefined, body });
        const out = answer(body);
        res.writeHead(out.status, { "content-type": "application/json" }).end(JSON.stringify(out.json));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return { seen, url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
  }

  it("MAIL-030 search goes through POST /api/public/v1/tools/{outlook}/execute with the key header and the named credential", async () => {
    const server = await platform((b) => ({ status: 200, json: { data: b.action === "microsoft_outlook-find-email" ? FIND : GET } }));
    try {
      const env = readEnv({ TRAMP_MAIL_LIVE: "yes", NEXUS_API_KEY: "nxs_test_not_a_key", NEXUS_BASE_URL: server.url });
      const port = createMailPort(env, { directory: LINKED, log: () => undefined });
      expect(port.describe().state).toBe("live");
      const found = await port.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
      expect(found.map((m) => m.attachments.map((a) => a.fileName))).toEqual([["F-2026-1042.pdf"]]);
      expect(server.seen.map((s) => [s.method, s.url, s.apiKey, s.body.action, s.body.credentialId])).toEqual([
        ["POST", `/api/public/v1/tools/${OUTLOOK_TOOL_ID}/execute`, "nxs_test_not_a_key", "microsoft_outlook-find-email", "cred_outlook_aurore"],
        ["POST", `/api/public/v1/tools/${OUTLOOK_TOOL_ID}/execute`, "nxs_test_not_a_key", "microsoft_outlook-get-message", "cred_outlook_aurore"],
      ]);
    } finally {
      await server.close();
    }
  });

  it("MAIL-031 a platform failure is upstream_down and the log keeps the REAL body", async () => {
    const reason = "Pipedream action failed: Could not find a property named 'x' on type 'microsoft.graph.message'.";
    const server = await platform(() => ({ status: 502, json: { error: { message: reason, code: "EXTERNAL_TOOL_EXECUTION_FAILED" } } }));
    try {
      const lines: string[] = [];
      const env = readEnv({ TRAMP_MAIL_LIVE: "yes", NEXUS_API_KEY: "nxs_test_not_a_key", NEXUS_BASE_URL: server.url });
      const port = createMailPort(env, { directory: LINKED, log: (l) => lines.push(l) });
      expect((await failureOf(port.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" }))).code).toBe("upstream_down");
      expect(lines.join("\n")).toContain(reason);
      expect(lines.join("\n")).toContain("502");
      expect(lines.join("\n")).not.toContain("nxs_test_not_a_key");
    } finally {
      await server.close();
    }
  });
});

describe("adapter-mail: live send and Gmail, on a fake transport only", () => {
  it("MAIL-040 a live send goes out from the linked centre mailbox, as a sent message (not a draft)", async () => {
    const { transport, calls } = fakeOutlook();
    const port = live(transport);
    await port.send({ from: MAILBOX, to: "invoices@garagenordique.test", subject: "Invoice please", body: "Hello", attachments: [] });
    expect(calls.map((c) => [c.action, c.credentialId, c.input.recipients, c.input.isDraft])).toEqual([
      ["microsoft_outlook-send-email", "cred_outlook_aurore", ["invoices@garagenordique.test"], false],
    ]);
    expect(await port.sent()).toEqual([]);
    expect((await failureOf(port.send({ from: "unknown@centres-example.test", to: "a@b-mail.test", subject: "s", body: "", attachments: [] }))).code).toBe("upstream_down");
    expect(calls).toHaveLength(1);
  });

  it("MAIL-041 Gmail: the query names the domain and asks for sender, subject, date and attachments only", async () => {
    const call = gmailSearchCall("cred_gmail", DOMAIN, "2026-11-01");
    expect(call.toolId).toBe(GMAIL_TOOL_ID);
    expect(call.input.q).toBe("from:garagenordique.test has:attachment after:2026/10/31");
    expect(call.input.fields).toEqual(["sender", "subject", "date", "attachments"]);
    const calls: ToolCall[] = [];
    const gmailDirectory: MailboxDirectory = { execute: async () => ({ provider: "gmail", credentialId: "cred_gmail", sharedMailboxUserId: null }) };
    const port = createLiveMailPort({ TRAMP_MAIL_LIVE: "yes" }, {
      directory: gmailDirectory,
      log: () => undefined,
      transport: {
        async execute(c) {
          calls.push(c);
          if (c.action === "gmail-find-email") {
            return { ok: true, value: [
              { id: "g1", sender: "Garage Nordique <invoices@garagenordique.test>", subject: "Facture", date: "Mon, 16 Nov 2026 09:05:12 +0100", attachments: [{ partId: "1", filename: "F-1.pdf", mimeType: "application/pdf" }] },
              { id: "g2", sender: "Fake <billing@notgaragenordique.test>", subject: "Facture", date: "Mon, 16 Nov 2026 09:05:12 +0100", attachments: [{ partId: "1", filename: "F-2.pdf", mimeType: "application/pdf" }] },
            ] };
          }
          return { ok: true, value: { filename: "F-1.pdf", mimeType: "application/pdf", size: 4, encoding: "base64", data: Buffer.from("%PDF").toString("base64") } };
        },
      },
    });
    const found = await port.searchBySupplierDomain({ mailbox: MAILBOX, domain: DOMAIN, since: "2026-11-01" });
    expect(found.map((m) => [m.messageId, m.from, m.receivedAt, m.attachments.map((a) => a.fileName)])).toEqual([
      ["g1", "invoices@garagenordique.test", "2026-11-16T09:05:12+01:00", ["F-1.pdf"]],
    ]);
    expect(calls.map((c) => c.action)).toEqual(["gmail-find-email", "gmail-get-attachment-content"]);
  });
});
