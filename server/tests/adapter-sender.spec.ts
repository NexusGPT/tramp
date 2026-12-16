import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createSenderPort } from "../src/adapters/sender/index.js";
import { createLiveSender } from "../src/adapters/sender/live.js";
import { composeCodeMail, headerSafe, parseCodeMail } from "../src/adapters/sender/message.js";
import { SINK_KEEPS } from "../src/adapters/sender/sink.js";
import { dotStuff, plaintextAllowed, smtpSend } from "../src/adapters/sender/smtp.js";
import { ApiFailure, readEnv } from "../src/ports/index.js";
import type { ServerEnv } from "../src/ports/index.js";

/**
 * Every SMTP server in this file is a fake listening on 127.0.0.1 inside this process. No test reaches a real
 * mailbox. The live switch is set only inside env OBJECTS handed to the factory, never in the process settings.
 */

interface Session {
  auth: { user: string; password: string; overTls: boolean } | null;
  mailFrom: string | null;
  rcptTo: string | null;
  data: string | null;
  commands: string[];
}

interface FakeOptions {
  startTls?: { key: string; cert: string };
  authReply?: string;
  silent?: boolean;
  authMechanisms?: string;
}

function startFakeSmtp(options: FakeOptions = {}): Promise<{ port: number; sessions: Session[]; connections: () => number; close: () => Promise<void> }> {
  const sessions: Session[] = [];
  let connections = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((raw) => {
    connections += 1;
    sockets.add(raw);
    if (options.silent) return;
    const session: Session = { auth: null, mailFrom: null, rcptTo: null, data: null, commands: [] };
    sessions.push(session);
    let socket: net.Socket = raw;
    let overTls = false;
    let buffer = "";
    let inData = false;
    let loginStep = 0;
    let loginUser = "";
    const say = (text: string) => socket.write(`${text}\r\n`);
    const onLine = (line: string) => {
      if (inData) return;
      session.commands.push(line.startsWith("AUTH") ? "AUTH" : line);
      const verb = line.split(" ")[0]?.toUpperCase();
      if (loginStep === 1) {
        loginUser = Buffer.from(line, "base64").toString("utf8");
        loginStep = 2;
        return say("334 UGFzc3dvcmQ6");
      }
      if (loginStep === 2) {
        session.auth = { user: loginUser, password: Buffer.from(line, "base64").toString("utf8"), overTls };
        loginStep = 0;
        return say(options.authReply ?? "235 2.7.0 ok");
      }
      if (verb === "EHLO") {
        const offers = ["250-fake.local", `250-AUTH ${options.authMechanisms ?? "PLAIN LOGIN"}`];
        if (options.startTls && !overTls) offers.push("250-STARTTLS");
        offers.push("250 8BITMIME");
        return say(offers.join("\r\n"));
      }
      if (verb === "STARTTLS" && options.startTls) {
        say("220 2.0.0 go ahead");
        detach();
        const secure = new tls.TLSSocket(raw, { isServer: true, key: options.startTls.key, cert: options.startTls.cert });
        socket = secure;
        overTls = true;
        buffer = "";
        attach(secure);
        return;
      }
      if (verb === "AUTH") {
        const [, mechanism, payload] = line.split(" ");
        if (mechanism === "LOGIN") {
          loginStep = 1;
          return say("334 VXNlcm5hbWU6");
        }
        const parts = Buffer.from(payload ?? "", "base64").toString("utf8").split("\u0000");
        session.auth = { user: parts[1] ?? "", password: parts[2] ?? "", overTls };
        return say(options.authReply ?? "235 2.7.0 ok");
      }
      if (verb === "MAIL") {
        session.mailFrom = line.slice(10);
        return say("250 ok");
      }
      if (verb === "RCPT") {
        session.rcptTo = line.slice(8);
        return say("250 ok");
      }
      if (verb === "DATA") {
        inData = true;
        return say("354 end with dot");
      }
      if (verb === "QUIT") {
        say("221 bye");
        return socket.end();
      }
      return say("502 not here");
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        session.data = buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        inData = false;
        say("250 queued");
      }
      let at = buffer.indexOf("\r\n");
      while (at >= 0 && !inData) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        onLine(line);
        at = buffer.indexOf("\r\n");
      }
    };
    const attach = (s: net.Socket) => {
      s.on("data", onData);
      s.on("error", () => undefined);
    };
    const detach = () => raw.removeAllListeners("data");
    attach(raw);
    say("220 fake.local ESMTP");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as net.AddressInfo;
      resolve({
        port: address.port,
        sessions,
        connections: () => connections,
        close: () =>
          new Promise((done) => {
            for (const s of sockets) s.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length > 0) await closers.pop()?.();
});

async function fake(options: FakeOptions = {}) {
  const server = await startFakeSmtp(options);
  closers.push(server.close);
  return server;
}

/** A settings object for ONE test; the process settings keep TRAMP_SENDER_LIVE=no. */
function envWith(port: number, live: "yes" | "no"): ServerEnv {
  return readEnv({
    TRAMP_SENDER_LIVE: live,
    TRAMP_TODAY: "2026-11-17",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(port),
    SMTP_USER: "codes@tramp.test",
    SMTP_PASSWORD: "pw-not-real-123",
    SMTP_FROM: "codes@tramp.test",
  });
}

function bodyOf(data: string): string {
  const [, body] = data.split("\r\n\r\n");
  return Buffer.from((body ?? "").replace(/\r\n/g, ""), "base64").toString("utf8");
}

let certificate: { key: string; cert: string };
beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), "tramp-sender-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "pipe" });
  certificate = { key: readFileSync(join(dir, "key.pem"), "utf8"), cert: readFileSync(join(dir, "cert.pem"), "utf8") };
});

describe("adapter-sender", () => {
  it("SEND-001 the test run's own settings never switch the live sender on", () => {
    expect(process.env.TRAMP_SENDER_LIVE).toBe("no");
    expect(readEnv({}).TRAMP_SENDER_LIVE).toBe("no");
  });

  it("SEND-002 default settings give the sink: it stores the code with the service's time and sends nothing", async () => {
    const port = createSenderPort(readEnv({ TRAMP_TODAY: "2026-11-17" }));
    expect(port.describe().state).toBe("sink");
    await port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null });
    const sent = await port.sent();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "camille@aurore.test", code: "482913", purpose: "sign_in" });
    expect(sent[0]?.at.startsWith("2026-11-17T")).toBe(true);
  });

  it("SEND-003 with a full SMTP account but the switch off, nothing connects to the server", async () => {
    const server = await fake();
    const port = createSenderPort(envWith(server.port, "no"));
    expect(port.describe().state).toBe("sink");
    await port.sendCode({ to: "marc@aurore.test", code: "111222", purpose: "invite", organisationName: "Aurore" });
    await new Promise((r) => setTimeout(r, 100));
    expect(server.connections()).toBe(0);
    expect(await port.sent()).toHaveLength(1);
  });

  it("SEND-004 the live sender refuses to start unless TRAMP_SENDER_LIVE is yes", async () => {
    const server = await fake();
    expect(() => createLiveSender(envWith(server.port, "no"))).toThrow(/refuses to start/);
    expect(() => createLiveSender(readEnv({}))).toThrow(/refuses to start/);
  });

  it("SEND-005 live: one code mail goes through the account (AUTH PLAIN, envelope, readable body), sent() stays empty", async () => {
    const server = await fake({ authMechanisms: "PLAIN" });
    const port = createSenderPort(envWith(server.port, "yes"));
    expect(port.describe().state).toBe("live");
    await port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null });
    const session = server.sessions[0];
    expect(session?.auth).toEqual({ user: "codes@tramp.test", password: "pw-not-real-123", overTls: false });
    expect(session?.mailFrom).toBe("<codes@tramp.test>");
    expect(session?.rcptTo).toBe("<camille@aurore.test>");
    expect(session?.data).toContain("Subject: Your tramp sign-in code: 482913");
    expect(bodyOf(session?.data ?? "")).toContain("Your sign-in code is 482913.");
    expect(session?.commands.at(-1)).toBe("QUIT");
    expect(await port.sent()).toEqual([]);
  });

  it("SEND-006 STARTTLS: the password is sent only after the connection is encrypted", async () => {
    const server = await fake({ startTls: certificate });
    const port = createLiveSender({ ...envWith(server.port, "yes"), SMTP_HOST: "localhost" }, { tls: { ca: certificate.cert } });
    await port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null });
    const session = server.sessions[0];
    expect(session?.commands.indexOf("STARTTLS")).toBeLessThan(session?.commands.indexOf("AUTH") ?? -1);
    expect(session?.auth?.overTls).toBe(true);
    expect(session?.data).toContain("482913");
  });

  it("SEND-007 a server certificate tramp cannot trust stops the send before any password", async () => {
    const server = await fake({ startTls: certificate });
    const lines: string[] = [];
    const port = createLiveSender({ ...envWith(server.port, "yes"), SMTP_HOST: "localhost" }, { log: (l) => lines.push(l) });
    await expect(port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null })).rejects.toMatchObject({ code: "upstream_down" });
    expect(server.sessions[0]?.auth).toBeNull();
    expect(lines.join("\n")).toMatch(/STARTTLS|certificate/i);
  });

  it("SEND-008 no plain-text password to another machine: only loopback hosts may skip STARTTLS", () => {
    expect(plaintextAllowed("127.0.0.1")).toBe(true);
    expect(plaintextAllowed("localhost")).toBe(true);
    expect(plaintextAllowed("smtp.example.com")).toBe(false);
    expect(plaintextAllowed("10.0.0.5")).toBe(false);
  });

  it("SEND-009 a refused login answers upstream_down; the log carries the server's reply, never the password or the code", async () => {
    const server = await fake({ authReply: "535 5.7.8 Authentication credentials invalid" });
    const lines: string[] = [];
    const port = createLiveSender(envWith(server.port, "yes"), { log: (l) => lines.push(l) });
    const failure = await port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiFailure);
    expect((failure as ApiFailure).code).toBe("upstream_down");
    const log = lines.join("\n");
    expect(log).toContain("535 5.7.8 Authentication credentials invalid");
    expect(log).not.toContain("pw-not-real-123");
    expect(log).not.toContain("482913");
  });

  it("SEND-010 a server that never answers gives upstream_down within the time limit", async () => {
    const server = await fake({ silent: true });
    const port = createLiveSender(envWith(server.port, "yes"), { timeoutMs: 300, log: () => undefined });
    const started = Date.now();
    await expect(port.sendCode({ to: "camille@aurore.test", code: "482913", purpose: "sign_in", organisationName: null })).rejects.toMatchObject({ code: "upstream_down" });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("SEND-011 live switch on but the account incomplete: the service still boots, /health says missing, a send answers upstream_down", async () => {
    const lines: string[] = [];
    const port = createLiveSender(readEnv({ TRAMP_SENDER_LIVE: "yes", SMTP_HOST: "127.0.0.1" }), { log: (l) => lines.push(l) });
    expect(port.describe()).toEqual({ state: "missing", note: "TRAMP_SENDER_LIVE is yes but SMTP_USER, SMTP_PASSWORD, SMTP_FROM are not set" });
    await expect(port.sendCode({ to: "a@b.test", code: "123456", purpose: "sign_in", organisationName: null })).rejects.toMatchObject({ code: "upstream_down" });
    expect(lines[0]).toContain("SMTP_USER");
  });

  it("SEND-012 AUTH LOGIN works when the server offers no PLAIN", async () => {
    const server = await fake({ authMechanisms: "LOGIN" });
    await createLiveSender(envWith(server.port, "yes")).sendCode({ to: "marc@aurore.test", code: "654321", purpose: "sign_up", organisationName: null });
    expect(server.sessions[0]?.auth).toEqual({ user: "codes@tramp.test", password: "pw-not-real-123", overTls: false });
  });

  it("SEND-013 an organisation name cannot add a header; a non-ASCII name is encoded and reads back", () => {
    const mail = parseCodeMail({ to: "marc@aurore.test", code: "123456", purpose: "invite", organisationName: "Aurore\r\nBcc: spy@evil.test" });
    const data = composeCodeMail(mail, "codes@tramp.test", new Date("2026-11-17T08:00:00Z"));
    const headers = data.split("\r\n\r\n")[0] ?? "";
    expect(headers).not.toMatch(/^Bcc:/m);
    expect(headers.split("\r\n")).toHaveLength(8);
    const accented = composeCodeMail(parseCodeMail({ ...mail, organisationName: "Crèche Étoile" }), "codes@tramp.test", new Date());
    const subject = /^Subject: =\?UTF-8\?B\?(.+)\?=$/m.exec(accented)?.[1] ?? "";
    expect(Buffer.from(subject, "base64").toString("utf8")).toBe("Crèche Étoile invited you to tramp");
    expect(headerSafe("a\u0000b\tc")).toBe("a b c");
  });

  it("SEND-014 a caller's defect is refused before any send: a bad address, a code that is not 6 digits, a line break in the address", async () => {
    const port = createSenderPort(readEnv({}));
    await expect(port.sendCode({ to: "not-an-email", code: "123456", purpose: "sign_in", organisationName: null })).rejects.toThrow(/to/);
    await expect(port.sendCode({ to: "a@b.test", code: "12345", purpose: "sign_in", organisationName: null })).rejects.toThrow(/code/);
    await expect(port.sendCode({ to: "a@b.test\r\nBcc: x@y.test", code: "123456", purpose: "sign_in", organisationName: null })).rejects.toThrow(/to/);
    expect(await port.sent()).toEqual([]);
  });

  it("SEND-015 a body line made of one dot cannot end the message early", async () => {
    expect(dotStuff("a\n.\n..b")).toBe("a\r\n..\r\n...b");
    const server = await fake();
    await smtpSend(
      { host: "127.0.0.1", port: server.port, user: "u", password: "p", heloName: "tramp.test", timeoutMs: 2000 },
      { from: "codes@tramp.test", to: "x@y.test", data: "Subject: t\r\n\r\nline one\r\n.\r\nline after the dot" },
    );
    expect(server.sessions[0]?.data).toContain("line after the dot");
  });

  it("SEND-016 the sink keeps only the latest codes", async () => {
    const port = createSenderPort(readEnv({}));
    for (let i = 0; i < SINK_KEEPS + 3; i += 1) {
      await port.sendCode({ to: `p${i}@b.test`, code: "123456", purpose: "sign_in", organisationName: null });
    }
    const sent = await port.sent();
    expect(sent).toHaveLength(SINK_KEEPS);
    expect(sent[0]?.to).toBe("p3@b.test");
  });
});
