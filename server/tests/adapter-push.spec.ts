import { generateKeyPairSync, verify } from "node:crypto";
import { createServer } from "node:http2";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { APNS_PRODUCTION, APNS_SANDBOX, createApnsPush } from "../src/adapters/push/apns.js";
import type { ApnsAnswer, ApnsRequest, PushLog } from "../src/adapters/push/apns.js";
import { TOKEN_REUSE_SECONDS } from "../src/adapters/push/apns-token.js";
import { http2Transport } from "../src/adapters/push/http2-transport.js";
import { apnsPayload, createPushPort, documentMissingNotice } from "../src/adapters/push/index.js";
import { apnsPayloadBytes } from "../src/adapters/push/payload.js";
import { ApiFailure } from "../src/ports/http.js";
import type { PushNotice } from "../src/ports/index.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";

/**
 * SPEC SOURCE: PRD loop 1 step 5 ("supplier, amount, date, 'document missing'"), capability contract CC31
 * (payload = kind plus movementId or billId, ids only, no key), docs/DIGEST.md trap 3 (keys never in a response).
 * No Apple key exists: Apple's adapter is driven through a recording transport and a local HTTP/2 server.
 */
const TOKEN_A = "a1".repeat(32);
const TOKEN_B = "b2".repeat(32);
const GARAGE = { supplier: "Garage Nordique", amount: { cents: 173140, currency: "EUR" as const }, paidOn: "2026-10-17", movementId: "mv_garage01" };

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const TEST_P8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const SETTINGS = { keyId: "KEY1234567", teamId: "TEAM123456", keyP8: TEST_P8, bundleId: "org.tramp.Tramp" };

function recorder(answer: (r: ApnsRequest, n: number) => ApnsAnswer | Error) {
  const requests: ApnsRequest[] = [];
  const transport = async (r: ApnsRequest): Promise<ApnsAnswer> => {
    requests.push(r);
    const a = answer(r, requests.length);
    if (a instanceof Error) throw a;
    return a;
  };
  return { requests, transport };
}
function logs() {
  const lines: Array<{ level: string; event: string; fields: Record<string, string | number> }> = [];
  const log: PushLog = (level, event, fields) => lines.push({ level, event, fields });
  return { lines, log };
}
const ok: ApnsAnswer = { status: 200, body: "" };
const notice = (tokens = [TOKEN_A]) => documentMissingNotice({ ...GARAGE, deviceTokens: tokens });

describe("adapter-push: the fake", () => {
  it("PUSH-001 records every notice, in order, and counts the device tokens as delivered", async () => {
    const push = createPushPort(readEnv({}));
    expect(await push.notify(notice([TOKEN_A, TOKEN_B]))).toEqual({ delivered: 2 });
    expect(await push.notify(notice([]))).toEqual({ delivered: 0 });
    const bill: PushNotice = { deviceTokens: [TOKEN_B], title: "Bill to approve", body: "Delvaux · €1,633.46", target: { kind: "bill", billId: "bill_delvaux1" } };
    await push.notify(bill);
    const sent = await push.sent();
    expect(sent).toHaveLength(3);
    expect(sent.map((n) => n.deviceTokens.length)).toEqual([2, 0, 1]);
    expect(sent[2]).toEqual(bill);
  });

  it("PUSH-002 the document-missing notice holds supplier, amount, date, 'document missing' and the payment id", async () => {
    const push = createPushPort(readEnv({}));
    await push.notify(notice());
    const [recorded] = await push.sent();
    expect(recorded?.title).toBe("Document missing");
    expect(recorded?.body).toBe("Garage Nordique · €1,731.40 · paid 17 Oct 2026 · document missing");
    expect(recorded?.target).toEqual({ kind: "movement", movementId: "mv_garage01" });
    expect(apnsPayload(recorded as PushNotice).target).toEqual({ kind: "movement", movementId: "mv_garage01" });
  });

  it("PUSH-003 refuses a malformed notice and records nothing", async () => {
    const push = createPushPort(readEnv({}));
    const good = notice();
    const bad: unknown[] = [
      { ...good, deviceTokens: ["NOT-HEX"] },
      { ...good, target: { kind: "movement", movementId: "doc_garage01" } },
      { ...good, title: "   " },
      { ...good, apiKey: "secret" },
      { ...good, target: { kind: "bill", movementId: "mv_garage01" } },
    ];
    for (const b of bad) await expect(push.notify(b as PushNotice)).rejects.toThrow(/push notice refused/);
    expect(() => documentMissingNotice({ ...GARAGE, deviceTokens: [], amount: { cents: -1, currency: "EUR" } })).toThrow();
    expect(() => documentMissingNotice({ ...GARAGE, deviceTokens: [], paidOn: "17/10/2026" })).toThrow();
    expect(() => documentMissingNotice({ ...GARAGE, deviceTokens: [], supplier: "  " })).toThrow(/supplier/);
    expect(await push.sent()).toEqual([]);
  });

  it("PUSH-004 sent() hands out copies: a caller cannot change the record", async () => {
    const push = createPushPort(readEnv({}));
    const n = notice();
    await push.notify(n);
    n.deviceTokens.push(TOKEN_B);
    const first = await push.sent();
    first[0]?.deviceTokens.push(TOKEN_B);
    expect((await push.sent())[0]?.deviceTokens).toEqual([TOKEN_A]);
  });

  it("PUSH-005 payload: alert plus the target ids only; a long supplier is cut; Apple's size limit is enforced", () => {
    const p = apnsPayload(notice());
    expect(Object.keys(p).sort()).toEqual(["aps", "target"]);
    expect(p.aps).toEqual({ alert: { title: "Document missing", body: "Garage Nordique · €1,731.40 · paid 17 Oct 2026 · document missing" }, sound: "default" });
    const long = documentMissingNotice({ ...GARAGE, deviceTokens: [], supplier: "X".repeat(500) });
    expect(long.body.startsWith(`${"X".repeat(79)}…`)).toBe(true);
    const huge = { ...notice(), body: "é".repeat(3000) };
    expect(() => apnsPayloadBytes(huge)).toThrow(/4096/);
  });
});

describe("adapter-push: the payload the iPhone shell reads", () => {
  it("PUSH-018 userInfo key 'target' is exactly PushNotice.target, for a payment and for a bill", () => {
    const payment = notice();
    const bill: PushNotice = { deviceTokens: [TOKEN_A], title: "Bill to approve", body: "Delvaux · €1,633.46", target: { kind: "bill", billId: "bill_delvaux1" } };
    for (const n of [payment, bill]) {
      const userInfo = JSON.parse(apnsPayloadBytes(n)) as Record<string, unknown>;
      expect(Object.keys(userInfo).sort()).toEqual(["aps", "target"]);
      expect(userInfo.target).toStrictEqual(n.target);
    }
    expect(JSON.parse(apnsPayloadBytes(payment)).target).toStrictEqual({ kind: "movement", movementId: "mv_garage01" });
    expect(JSON.parse(apnsPayloadBytes(bill)).target).toStrictEqual({ kind: "bill", billId: "bill_delvaux1" });
  });
});

describe("adapter-push: choosing the adapter", () => {
  it("PUSH-006 default settings give the fake, and /health's push line says fake", () => {
    expect(buildPorts(readEnv({})).push.describe().state).toBe("fake");
  });

  it("PUSH-007 Apple's mode without its settings boots as 'missing', names the settings, answers upstream_down", async () => {
    const { lines, log } = logs();
    const push = createPushPort(readEnv({ TRAMP_PUSH_MODE: "apns", APNS_KEY_ID: "KEY1234567" }), { log });
    expect(push.describe()).toEqual({ state: "missing", note: "Apple notifications not configured: APNS_TEAM_ID, APNS_KEY_P8, APNS_BUNDLE_ID not set" });
    const err = await push.notify(notice()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect((err as ApiFailure).code).toBe("upstream_down");
    expect(lines[0]?.event).toBe("push.not_configured");
  });

  it("PUSH-008 an unreadable key is 'missing'; neither the note nor the error carries the key text", async () => {
    const fakeKey = "-----BEGIN PRIVATE KEY-----\\nTOTALLYNOTAKEYQUITESECRETVALUE\\n-----END PRIVATE KEY-----";
    const push = createPushPort(readEnv({ TRAMP_PUSH_MODE: "apns", APNS_KEY_ID: "K", APNS_TEAM_ID: "T", APNS_BUNDLE_ID: "org.tramp.Tramp", APNS_KEY_P8: fakeKey }), { log: logs().log });
    expect(push.describe().state).toBe("missing");
    expect(push.describe().note).not.toContain("TOTALLYNOTAKEY");
    const err = (await push.notify(notice()).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain("TOTALLYNOTAKEY");
  });

  it("PUSH-009 a one-line key with literal \\n is accepted; Apple's mode then reports live", () => {
    const oneLine = TEST_P8.replace(/\n/g, "\\n");
    const push = createPushPort(readEnv({ TRAMP_PUSH_MODE: "apns", APNS_KEY_ID: "K", APNS_TEAM_ID: "T", APNS_BUNDLE_ID: "org.tramp.Tramp", APNS_KEY_P8: oneLine }), { transport: recorder(() => ok).transport });
    expect(push.describe()).toEqual({ state: "live", note: "Apple notification service, topic org.tramp.Tramp" });
  });
});

function decodeJwt(token: string) {
  const [h, c, s] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(h ?? "", "base64url").toString()) as Record<string, unknown>,
    claims: JSON.parse(Buffer.from(c ?? "", "base64url").toString()) as Record<string, unknown>,
    valid: verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s ?? "", "base64url")),
  };
}
const bearer = (r: ApnsRequest | undefined) => (r?.headers.authorization ?? "").replace(/^bearer /, "");

describe("adapter-push: Apple's adapter", () => {
  it("PUSH-010 sends one signed HTTP/2 request per token with Apple's headers and the payload", async () => {
    const { requests, transport } = recorder(() => ok);
    const push = createApnsPush(SETTINGS, transport, { log: logs().log, nowSeconds: () => 1_800_000_000 });
    expect(await push.notify(notice([TOKEN_A, TOKEN_B]))).toEqual({ delivered: 2 });
    expect(requests.map((r) => `${r.origin}${r.path}`)).toEqual([`${APNS_PRODUCTION}/3/device/${TOKEN_A}`, `${APNS_PRODUCTION}/3/device/${TOKEN_B}`]);
    expect(requests[0]?.headers).toMatchObject({ "apns-topic": "org.tramp.Tramp", "apns-push-type": "alert", "apns-priority": "10" });
    expect(JSON.parse(requests[0]?.body ?? "")).toEqual(apnsPayload(notice()));
    const jwt = decodeJwt(bearer(requests[0]));
    expect(jwt.valid).toBe(true);
    expect(jwt.header).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(jwt.claims).toEqual({ iss: "TEAM123456", iat: 1_800_000_000 });
    expect(await push.sent()).toEqual([]);
  });

  it("PUSH-011 a token Apple calls BadDeviceToken in production is retried once on the sandbox", async () => {
    const { requests, transport } = recorder((r) => (r.origin === APNS_PRODUCTION ? { status: 400, body: '{"reason":"BadDeviceToken"}' } : ok));
    const push = createApnsPush(SETTINGS, transport, { log: logs().log });
    expect(await push.notify(notice())).toEqual({ delivered: 1 });
    expect(requests.map((r) => r.origin)).toEqual([APNS_PRODUCTION, APNS_SANDBOX]);
  });

  it("PUSH-012 an unregistered phone counts as not delivered, logs a warning and does not fail the call", async () => {
    const { lines, log } = logs();
    const push = createApnsPush(SETTINGS, recorder(() => ({ status: 410, body: '{"reason":"Unregistered"}' })).transport, { log });
    expect(await push.notify(notice())).toEqual({ delivered: 0 });
    expect(lines).toEqual([{ level: "warn", event: "push.token_gone", fields: { tokenEnd: TOKEN_A.slice(-6), reason: "Unregistered" } }]);
  });

  it("PUSH-013 Apple not answering for every token is upstream_down; the log carries Apple's real reason", async () => {
    const { lines, log } = logs();
    const down = createApnsPush(SETTINGS, recorder(() => new Error("connect ECONNREFUSED")).transport, { log });
    const err = (await down.notify(notice()).catch((e: unknown) => e)) as ApiFailure;
    expect(err.code).toBe("upstream_down");
    expect(lines[0]?.fields.reason).toContain("ECONNREFUSED");
    const half = createApnsPush(SETTINGS, recorder((_r, n) => (n === 1 ? { status: 503, body: '{"reason":"ServiceUnavailable"}' } : ok)).transport, { log });
    expect(await half.notify(notice([TOKEN_A, TOKEN_B]))).toEqual({ delivered: 1 });
    expect(lines.at(-1)?.fields.reason).toBe("503 ServiceUnavailable");
  });

  it("PUSH-014 the provider token is reused for 50 minutes, renewed after, and renewed on ExpiredProviderToken", async () => {
    let now = 1_800_000_000;
    const { requests, transport } = recorder((_r, n) => (n === 3 ? { status: 403, body: '{"reason":"ExpiredProviderToken"}' } : ok));
    const push = createApnsPush(SETTINGS, transport, { log: logs().log, nowSeconds: () => now });
    await push.notify(notice());
    now += TOKEN_REUSE_SECONDS - 1;
    await push.notify(notice());
    expect(bearer(requests[1])).toBe(bearer(requests[0]));
    now += 1;
    expect(await push.notify(notice())).toEqual({ delivered: 1 });
    expect(decodeJwt(bearer(requests[2])).claims.iat).toBe(now);
    expect(bearer(requests[3])).not.toBe(bearer(requests[2]));
    expect(decodeJwt(bearer(requests[3])).valid).toBe(true);
  });

  it("PUSH-015 no log line, error or request header ever carries the .p8 key", async () => {
    const { lines, log } = logs();
    const { requests, transport } = recorder(() => ({ status: 500, body: '{"reason":"InternalServerError"}' }));
    const err = (await createApnsPush(SETTINGS, transport, { log }).notify(notice()).catch((e: unknown) => e)) as Error;
    const keyBody = TEST_P8.split("\n")[1] ?? "";
    expect(keyBody.length).toBeGreaterThan(20);
    const everything = JSON.stringify({ lines, message: err.message, requests });
    expect(everything).not.toContain(keyBody);
    expect(everything).not.toContain("PRIVATE KEY");
  });
});

describe("adapter-push: the real HTTP/2 transport", () => {
  it("PUSH-016 posts over HTTP/2 to a local server and reads its status and body", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", () => {
        seen.push({ method: req.method, path: req.url, topic: req.headers["apns-topic"], body });
        res.writeHead(410, { "content-type": "application/json" });
        res.end('{"reason":"Unregistered"}');
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const transport = http2Transport({ timeoutMs: 2000 });
    try {
      const answer = await transport({ origin, path: `/3/device/${TOKEN_A}`, headers: { "apns-topic": "org.tramp.Tramp" }, body: '{"x":1}' });
      expect(answer).toEqual({ status: 410, body: '{"reason":"Unregistered"}' });
      expect(seen).toEqual([{ method: "POST", path: `/3/device/${TOKEN_A}`, topic: "org.tramp.Tramp", body: '{"x":1}' }]);
    } finally {
      transport.close();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("PUSH-017 a server that never answers fails within the timeout", async () => {
    const server = createServer(() => undefined);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const transport = http2Transport({ timeoutMs: 300 });
    try {
      await expect(transport({ origin, path: "/3/device/x", headers: {}, body: "{}" })).rejects.toThrow(/within 300 ms/);
    } finally {
      transport.close();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
