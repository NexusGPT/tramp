/**
 * core-seams-v3 round 2 (svc-bills-intake CS-B4, HR-BILL-14): the files port signs a one-use WRITE link
 * (signedWrite) and PUT /files/{key} takes the bytes through it: its signature, expiry, declared size and type must
 * hold, and a key already written is never written again. A read link never writes. Local disk store; no database.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import type { BuiltApp } from "../../src/app.js";
import { buildPorts } from "../../src/ports/build.js";
import { brusselsDate, readEnv } from "../../src/ports/index.js";
import type { Clock, Ports } from "../../src/ports/index.js";

const dir = mkdtempSync(join(tmpdir(), "cs3-files-write-"));
const env = readEnv({ TRAMP_FILES_DIR: dir, TRAMP_PUBLIC_URL: "http://127.0.0.1:3210", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
let at = "2026-11-17T10:00:00+01:00";
const clock: Clock = { now: () => at, today: () => brusselsDate(new Date(at)) };
let ports: Ports;
let built: BuiltApp;
beforeAll(async () => {
  ports = { ...buildPorts(env), clock };
  built = await buildApp({ env, ports });
}, 120_000); // buildApp loads every route file: slow on a loaded machine
afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

type Write = (input: { key: string; contentType: string; sizeBytes: number; expiresInSeconds: number }) => Promise<{ url: string; expiresAt: string }>;
const signedWrite = (): Write => {
  const w = (ports.files as unknown as { signedWrite?: Write }).signedWrite;
  expect(typeof w, "the files port signs write links").toBe("function");
  return (w as Write).bind(ports.files);
};
const put = (url: string, bytes: Buffer, type = "application/pdf") =>
  built.app.inject({ method: "PUT", url: url.replace(/^https?:\/\/[^/]+/, ""), payload: bytes, headers: { "content-type": type } });
const codeOf = (body: string) => (JSON.parse(body) as { error?: { code: string } }).error?.code;

describe("CS3-WRITE a signed write link", () => {
  it("takes 20 MB (above the 15 MB body limit) once, exactly as declared; the store then holds those bytes", async () => {
    const big = Buffer.alloc(20 * 1024 * 1024, 0x41);
    const link = await signedWrite()({ key: "uploads/org_demogroup/upl_cs3write01/scan.pdf", contentType: "application/pdf", sizeBytes: big.length, expiresInSeconds: 900 });
    expect(link.expiresAt).toBe("2026-11-17T10:15:00+01:00");
    const first = await put(link.url, big);
    expect(first.statusCode, first.body.slice(0, 200)).toBe(200);
    expect(Buffer.from(await ports.files.get("uploads/org_demogroup/upl_cs3write01/scan.pdf")).equals(big)).toBe(true);
    const again = await put(link.url, Buffer.alloc(big.length, 0x42));
    expect([again.statusCode, codeOf(again.body)], "one use: a second write is refused").toEqual([403, "not_allowed"]);
    expect(Buffer.from(await ports.files.get("uploads/org_demogroup/upl_cs3write01/scan.pdf")).equals(big), "the first bytes stay").toBe(true);
  });

  it("refuses another size, another type, a changed link, a read link, and a link past its expiry on the service clock", async () => {
    const w = signedWrite();
    const key = (n: number) => `uploads/org_demogroup/upl_cs3write1${n}/scan.pdf`;
    const one = await w({ key: key(1), contentType: "application/pdf", sizeBytes: 10, expiresInSeconds: 900 });
    expect([(await put(one.url, Buffer.alloc(11))).statusCode, (await put(one.url, Buffer.alloc(10), "image/png")).statusCode], "size, type").toEqual([400, 403]);
    expect((await put(one.url.replace(/z=10/, "z=11"), Buffer.alloc(11))).statusCode, "a changed size in the link").toBe(403);
    await ports.files.put({ key: key(2), bytes: new Uint8Array([1]), contentType: "application/pdf" });
    const read = await ports.files.signedRead({ key: key(2), fileName: "scan.pdf", contentType: "application/pdf", expiresInSeconds: 900 });
    expect((await put(read.url, Buffer.alloc(1))).statusCode, "a read link never writes").toBeGreaterThanOrEqual(400);
    const late = await w({ key: key(3), contentType: "application/pdf", sizeBytes: 10, expiresInSeconds: 60 });
    at = "2026-11-17T10:02:00+01:00";
    expect([(await put(late.url, Buffer.alloc(10))).statusCode], "expired").toEqual([403]);
    at = "2026-11-17T10:00:00+01:00";
    const other = await built.app.inject({ method: "POST", url: "/v1/auth/code", payload: Buffer.alloc(5), headers: { "content-type": "application/pdf" } });
    expect(other.statusCode, "raw bytes reach no other route").toBe(400);
  });
});
