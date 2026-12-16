import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDiskFiles, type DiskFiles } from "../src/adapters/files/index.js";
import { buildApp, type BuiltApp } from "../src/app.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";

/**
 * GET /files/{key} (docs/CONTRACT-DELTAS.md 11): no sign-in; a file only through a link with a good signature and
 * a future expiry; an unsafe key refused exactly as the store refuses it. CT-088 to CT-093.
 */
const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
const dir = mkdtempSync(join(tmpdir(), "tramp-files-route-"));
const secret = randomBytes(32);
const PUBLIC = "http://tramp.test";
const disk: DiskFiles = createDiskFiles({ dir, publicUrl: PUBLIC }, { secret });
const pastDisk: DiskFiles = createDiskFiles({ dir, publicUrl: PUBLIC }, { secret, now: () => new Date(Date.now() - 3_600_000) });
const KEY = "ent_aurore01/doc_gnphoto01/inv-a.jpg";
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let built: BuiltApp;
const pathOf = (url: string): string => url.slice(PUBLIC.length);

beforeAll(async () => {
  await disk.put({ key: KEY, bytes: BYTES, contentType: "image/jpeg" });
  built = await buildApp({ env, ports: { ...buildPorts(env), files: disk } });
});
afterAll(async () => {
  await built.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("GET /files/{key}: signed links of the disk and postgres stores", () => {
  it("CT-088 a good link answers the exact bytes, typed and named, with no session", async () => {
    const link = await disk.signedRead({ key: KEY, fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 });
    const res = await built.app.inject({ method: "GET", url: pathOf(link.url) });
    expect(res.statusCode).toBe(200);
    expect(Buffer.from(res.rawPayload).equals(Buffer.from(BYTES))).toBe(true);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["content-disposition"]).toContain('filename="inv-a.jpg"');
  });

  it("CT-089 an expired link is not_allowed", async () => {
    const link = await pastDisk.signedRead({ key: KEY, fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 });
    const res = await built.app.inject({ method: "GET", url: pathOf(link.url) });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: { code: "not_allowed", message: "this file link has expired" } });
  });

  it("CT-090 an unsafe key is invalid, refused before any file is read", async () => {
    const link = await disk.signedRead({ key: KEY, fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 });
    const query = pathOf(link.url).split("?")[1] ?? "";
    for (const unsafe of ["ent_aurore01/..%2F..%2Fetc%2Fpasswd", "ent_aurore01//inv-a.jpg", "%2Fetc%2Fpasswd"]) {
      const res = await built.app.inject({ method: "GET", url: `/files/${unsafe}?${query}` });
      expect(res.statusCode, unsafe).toBe(400);
      expect(res.json().error.code).toBe("invalid");
    }
  });

  it("CT-091 a link moved to another key, or with a longer expiry, is not_allowed", async () => {
    await disk.put({ key: "ent_cobalt01/doc_other001/x.pdf", bytes: new Uint8Array([1]), contentType: "application/pdf" });
    const url = pathOf((await disk.signedRead({ key: KEY, fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 })).url);
    const moved = url.replace("ent_aurore01/doc_gnphoto01/inv-a.jpg", "ent_cobalt01/doc_other001/x.pdf");
    const longer = url.replace(/e=(\d+)/, (_, e: string) => `e=${Number(e) + 86_400}`);
    for (const u of [moved, longer]) expect((await built.app.inject({ method: "GET", url: u })).statusCode).toBe(403);
  });

  it("CT-092 a good link to a file no longer stored is not_found", async () => {
    const link = await disk.signedRead({ key: "ent_aurore01/doc_gone0001/x.pdf", fileName: "x.pdf", contentType: "application/pdf", expiresInSeconds: 60 });
    expect((await built.app.inject({ method: "GET", url: pathOf(link.url) })).statusCode).toBe(404);
  });

  it("CT-093 on a copy whose files are in an S3 store, the route finds nothing (links go to the store)", async () => {
    const s3Env = readEnv({ TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://store.example.be", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "AK", S3_SECRET_ACCESS_KEY: "S" });
    const s3App = await buildApp({ env: s3Env, ports: buildPorts(s3Env) });
    try {
      expect((await s3App.app.inject({ method: "GET", url: "/files/a/b?e=1&n=x&t=y&s=z" })).statusCode).toBe(404);
    } finally {
      await s3App.app.close();
    }
  });
});
