import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { SignedFileLink } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDiskFiles, createFilesPort, createS3Files, downloadHeaders, regionOf, type DiskFiles } from "../src/adapters/files/index.js";
import { ApiFailure, readEnv, type FilesPort } from "../src/ports/index.js";
import { RCLONE, allBytes, cleanUpStandIns, closers, freePort, plainFetch, startS3, temp, type S3Server } from "./fixtures/contract/files-stand-ins.js";

/**
 * adapter-files: the SAME put / get / signed-read battery runs on the local-disk store and on a real
 * S3-compatible server (`rclone serve s3`, which checks every SigV4 signature and every link's expiry).
 * Keys of the S3 server are drawn at random per run; nothing is written outside a temp folder.
 */


interface Store {
  name: string;
  port: FilesPort;
  /** Fetches a signed link the way a phone would: plain GET, no credentials. */
  fetchLink(url: string): Promise<{ status: number; bytes: Uint8Array; headers: Record<string, string> }>;
  /** The same store whose clock runs `offsetMs` behind: its links are checked by the real-time store. */
  earlier(offsetMs: number): FilesPort;
}


/** Disk store behind a tiny HTTP server that answers its links the way the future /files route will. */
async function diskStore(): Promise<Store & { disk: DiskFiles }> {
  const dir = await mkdtemp(path.join(tmpdir(), "tramp-files-disk-"));
  temp.push(dir);
  const httpPort = await freePort();
  const secret = randomBytes(32);
  const where = { dir, publicUrl: `http://127.0.0.1:${httpPort}` };
  const disk = createDiskFiles(where, { secret });
  const earlier = (offsetMs: number): FilesPort => createDiskFiles(where, { secret, now: () => new Date(Date.now() - offsetMs) });
  const server: Server = createServer((req, res) => {
    void disk.open(req.url ?? "").then((opened) => {
      if (!opened.ok) {
        res.writeHead(opened.why === "missing" ? 404 : 403, { "content-type": "text/plain" }).end(opened.why);
        return;
      }
      res.writeHead(200, downloadHeaders(opened)).end(Buffer.from(opened.bytes));
    });
  });
  await new Promise<void>((resolve) => server.listen(httpPort, "127.0.0.1", resolve));
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { name: "disk", port: disk, disk, fetchLink: plainFetch, earlier };
}


let s3: S3Server | null = null;
const stores: Store[] = [];

beforeAll(async () => {
  stores.push(await diskStore());
  if (RCLONE) {
    s3 = await startS3();
    const config = s3;
    stores.push({
      name: "s3",
      port: createS3Files(config),
      fetchLink: plainFetch,
      earlier: (offsetMs) => createS3Files(config, { now: () => new Date(Date.now() - offsetMs) }),
    });
  }
}, 30_000);

afterAll(cleanUpStandIns);


const storeNames = RCLONE ? ["disk", "s3"] : ["disk"];
const storeOf = (name: string): Store => {
  const found = stores.find((s) => s.name === name);
  if (!found) throw new Error(`store ${name} did not start`);
  return found;
};

it("FILE-001 the S3-compatible server is present, so both stores run the battery", () => {
  expect(RCLONE, "rclone is not installed: the S3 half of the battery cannot run on this machine").toBe(true);
});

describe.each(storeNames)("store %s", (name) => {
  it(`FILE-002 put then get returns the exact bytes (${name})`, async () => {
    const { port } = storeOf(name);
    const bytes = allBytes();
    await port.put({ key: "ent_aurore01/doc_abc123/photo.jpg", bytes, contentType: "image/jpeg" });
    expect(Buffer.from(await port.get("ent_aurore01/doc_abc123/photo.jpg")).equals(Buffer.from(bytes))).toBe(true);
  });

  it(`FILE-003 a second put on the same key replaces the file (${name})`, async () => {
    const { port } = storeOf(name);
    await port.put({ key: "ent_aurore01/replace.pdf", bytes: new Uint8Array([1, 2, 3]), contentType: "application/pdf" });
    await port.put({ key: "ent_aurore01/replace.pdf", bytes: new Uint8Array([9]), contentType: "application/pdf" });
    expect([...(await port.get("ent_aurore01/replace.pdf"))]).toEqual([9]);
  });

  it(`FILE-004 a signed read opens the file with no credentials, typed and named (${name})`, async () => {
    const { port, fetchLink } = storeOf(name);
    const bytes = allBytes();
    await port.put({ key: "ent_aurore01/exports/2026-11.zip", bytes, contentType: "application/zip" });
    const link = await port.signedRead({ key: "ent_aurore01/exports/2026-11.zip", fileName: "Aurore 2026-11 été.zip", contentType: "application/zip", expiresInSeconds: 3600 });
    expect(SignedFileLink.safeParse(link).success).toBe(true);
    expect(link.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    const got = await fetchLink(link.url);
    expect(got.status).toBe(200);
    expect(Buffer.from(got.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(got.headers["content-type"]).toBe("application/zip");
    expect(got.headers["content-disposition"]).toContain("filename*=UTF-8''Aurore%202026-11%20%C3%A9t%C3%A9.zip");
  });

  it(`FILE-005 a signed read expires: the same link answers before and is refused after (${name})`, async () => {
    const { port, fetchLink } = storeOf(name);
    await port.put({ key: "ent_aurore01/short.pdf", bytes: new Uint8Array([7, 7, 7]), contentType: "application/pdf" });
    const link = await port.signedRead({ key: "ent_aurore01/short.pdf", fileName: "short.pdf", contentType: "application/pdf", expiresInSeconds: 2 });
    expect((await fetchLink(link.url)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 3200));
    const after = await fetchLink(link.url);
    // AWS answers 403 "Request has expired"; rclone 400 "…exceeds the maximum allowed"; the disk route 403 "expired".
    expect([400, 403]).toContain(after.status);
    expect(Buffer.from(after.bytes).toString("utf8")).toMatch(/expired|exceeds the maximum allowed/i);
  }, 15_000);

  it(`FILE-015 the store honours each link's own lifetime: signed 20 minutes ago, 1 hour opens and 10 minutes does not (${name})`, async () => {
    const { port, earlier, fetchLink } = storeOf(name);
    const past = earlier(20 * 60 * 1000);
    await port.put({ key: "ent_aurore01/lifetime.pdf", bytes: new Uint8Array([5]), contentType: "application/pdf" });
    const hour = await past.signedRead({ key: "ent_aurore01/lifetime.pdf", fileName: "l.pdf", contentType: "application/pdf", expiresInSeconds: 3600 });
    const tenMinutes = await past.signedRead({ key: "ent_aurore01/lifetime.pdf", fileName: "l.pdf", contentType: "application/pdf", expiresInSeconds: 600 });
    expect((await fetchLink(hour.url)).status).toBe(200);
    expect([400, 403]).toContain((await fetchLink(tenMinutes.url)).status);
    expect(Date.parse(tenMinutes.expiresAt)).toBeLessThan(Date.now());
    expect(Date.parse(hour.expiresAt)).toBeGreaterThan(Date.now());
  });

  it(`FILE-006 a tampered link is refused: another key, a longer expiry (${name})`, async () => {
    const { port, fetchLink } = storeOf(name);
    await port.put({ key: "ent_aurore01/a.pdf", bytes: new Uint8Array([1]), contentType: "application/pdf" });
    await port.put({ key: "ent_other01/b.pdf", bytes: new Uint8Array([2]), contentType: "application/pdf" });
    const link = await port.signedRead({ key: "ent_aurore01/a.pdf", fileName: "a.pdf", contentType: "application/pdf", expiresInSeconds: 60 });
    const otherKey = link.url.replace("ent_aurore01/a.pdf", "ent_other01/b.pdf");
    expect(otherKey).not.toBe(link.url);
    expect((await fetchLink(otherKey)).status).toBe(403);
    const longer = name === "s3" ? link.url.replace("X-Amz-Expires=60", "X-Amz-Expires=600") : link.url.replace(/([?&]e=)(\d+)/, (_m, p: string, v: string) => `${p}${Number(v) + 600}`);
    expect(longer).not.toBe(link.url);
    expect((await fetchLink(longer)).status).toBe(403);
  });

  it(`FILE-007 get of a key never stored answers not_found (${name})`, async () => {
    const { port } = storeOf(name);
    await expect(port.get("ent_aurore01/never-stored.pdf")).rejects.toMatchObject({ code: "not_found" });
  });

  it(`FILE-008 a key that climbs out of the store is refused before any I/O (${name})`, async () => {
    const { port } = storeOf(name);
    for (const key of ["../escape.pdf", "a/../../escape.pdf", "/abs.pdf", "a//b.pdf", "", "a\\b.pdf"]) {
      await expect(port.put({ key, bytes: new Uint8Array([1]), contentType: "application/pdf" })).rejects.toThrow(/refused storage key/);
      await expect(port.get(key)).rejects.toThrow(/refused storage key/);
    }
  });

  it(`FILE-009 a signed read longer than 7 days or under 1 second is refused (${name})`, async () => {
    const { port } = storeOf(name);
    for (const expiresInSeconds of [0, 1.5, 7 * 24 * 3600 + 1]) {
      await expect(port.signedRead({ key: "ent_aurore01/a.pdf", fileName: "a.pdf", contentType: "application/pdf", expiresInSeconds })).rejects.toThrow(/signed read lasts/);
    }
  });
});

describe("S3 failures carry the store's real answer", () => {
  it.skipIf(!RCLONE)("FILE-010 a wrong secret is upstream_down, and the log line holds the store's error body", async () => {
    if (!s3) throw new Error("S3 server not started");
    const lines: string[] = [];
    const bad = createS3Files({ ...s3, secretAccessKey: "not-the-secret" }, { log: (l) => lines.push(l) });
    const failure = await bad.put({ key: "x/y.pdf", bytes: new Uint8Array([1]), contentType: "application/pdf" }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiFailure);
    expect((failure as ApiFailure).code).toBe("upstream_down");
    expect((failure as ApiFailure).message).toMatch(/HTTP 403 SignatureDoesNotMatch/);
    expect(lines.join("\n")).toMatch(/<Code>SignatureDoesNotMatch<\/Code>/);
    expect(lines.join("\n")).not.toContain("not-the-secret");
  });

  it("FILE-011 a store that does not answer is upstream_down, with the network cause logged", async () => {
    const lines: string[] = [];
    const port = await freePort();
    const dead = createS3Files({ endpoint: `http://127.0.0.1:${port}`, bucket: "b", accessKeyId: "AKTEST", secretAccessKey: "s" }, { log: (l) => lines.push(l), timeoutMs: 2000 });
    await expect(dead.get("a/b.pdf")).rejects.toMatchObject({ code: "upstream_down" });
    expect(lines.join("\n")).toMatch(/no answer from 127\.0\.0\.1:\d+: .*ECONNREFUSED/);
  });
});

describe("the factory reads the settings", () => {
  it("FILE-012 default settings give the disk store; s3 mode with no settings boots 'missing' and refuses each call", async () => {
    const disk = createFilesPort(readEnv({ TRAMP_FILES_DIR: path.join(tmpdir(), "tramp-files-unused") }));
    expect(disk.describe().state).toBe("live");
    expect(disk.describe().note).toMatch(/local disk store/);
    const missing = createFilesPort(readEnv({ TRAMP_FILES_MODE: "s3", S3_BUCKET: "b" }));
    expect(missing.describe()).toEqual({ state: "missing", note: "S3 file store not configured: S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY missing" });
    await expect(missing.get("a/b.pdf")).rejects.toMatchObject({ code: "upstream_down" });
  });

  it("FILE-013 a configured s3 mode never puts a key in its health note", () => {
    const port = createFilesPort(readEnv({ TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://abc.r2.cloudflarestorage.com", S3_BUCKET: "tramp", S3_ACCESS_KEY_ID: "AKIDVISIBLE", S3_SECRET_ACCESS_KEY: "SECRETVISIBLE" }));
    expect(port.describe().state).toBe("live");
    expect(JSON.stringify(port.describe())).not.toMatch(/AKIDVISIBLE|SECRETVISIBLE/);
  });

  it("FILE-014 the signing region follows the endpoint", () => {
    expect(regionOf("https://abc.r2.cloudflarestorage.com")).toBe("auto");
    expect(regionOf("https://s3.fr-par.scw.cloud")).toBe("fr-par");
    expect(regionOf("https://s3.eu-west-1.amazonaws.com")).toBe("eu-west-1");
    expect(regionOf("http://127.0.0.1:9000")).toBe("us-east-1");
  });
});
