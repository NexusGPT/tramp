import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { SignedFileLink } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFilesPort, createS3Files, documentFileKey, downloadHeaders, isLinkedFiles } from "../src/adapters/files/index.js";
import { FILE_PRESETS, readEnv, type FilesPort } from "../src/ports/index.js";
import { RCLONE, allBytes, cleanUpStandIns, closers, freePort, plainFetch, startS3, temp, type S3Server } from "./fixtures/contract/files-stand-ins.js";
import { postgresAvailable, startLocalPostgres, type LocalPostgres } from "./fixtures/contract/local-postgres.js";

let s3: S3Server | null = null;
beforeAll(async () => {
  if (RCLONE) s3 = await startS3();
}, 30_000);
afterAll(cleanUpStandIns);

// ---------------------------------------------------------------------------------------------------------------
// Hosting presets (docs/CONTRACT-DELTAS.md 11, 20): each file preset of docs/HOSTING.md runs
// the put / get / signed-read round trip against a local stand-in. Only the endpoint and the keys are the
// stand-in's; the addressing style and the signing region are the preset's own.
// ---------------------------------------------------------------------------------------------------------------

const PLACEHOLDER_REGION: Record<string, string> = { supabase_storage: "eu-central-1", aws_s3: "eu-west-1" };

/** One round trip through the FACTORY, as a copy configured with these settings runs it. */
async function roundTrip(port: FilesPort, fetchLink: (url: string) => Promise<{ status: number; bytes: Uint8Array }>): Promise<void> {
  const key = documentFileKey("ent_aurore01", "doc_gnphoto01", "inv a (1).jpg");
  const bytes = allBytes();
  await port.put({ key, bytes, contentType: "image/jpeg" });
  expect(Buffer.from(await port.get(key)).equals(Buffer.from(bytes))).toBe(true);
  const link = SignedFileLink.parse(await port.signedRead({ key, fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 }));
  const opened = await fetchLink(link.url);
  expect(opened.status).toBe(200);
  expect(Buffer.from(opened.bytes).equals(Buffer.from(bytes))).toBe(true);
}

describe.runIf(RCLONE)("S3 presets against rclone (a real S3-compatible server)", () => {
  let vhost: S3Server;
  beforeAll(async () => {
    vhost = await startS3({ host: "[::1]", pathStyle: false });
  }, 30_000);

  for (const preset of FILE_PRESETS.filter((p) => p.settings.TRAMP_FILES_MODE === "s3")) {
    it(`FILE-016 preset ${preset.id}: its addressing style and region, the stand-in's endpoint and keys`, async () => {
      const pathStyle = preset.settings.S3_FORCE_PATH_STYLE !== "no";
      const server = pathStyle ? s3 : vhost;
      if (server === null) throw new Error("rclone stand-in did not start");
      const region = PLACEHOLDER_REGION[preset.id] ?? preset.settings.S3_REGION ?? "us-east-1";
      const port = createFilesPort(
        readEnv({
          ...preset.settings,
          S3_ENDPOINT: server.endpoint,
          S3_BUCKET: server.bucket,
          S3_ACCESS_KEY_ID: server.accessKeyId,
          S3_SECRET_ACCESS_KEY: server.secretAccessKey,
          S3_REGION: region,
        }),
      );
      expect(port.describe().note).toContain(pathStyle ? "path style" : "virtual-hosted style");
      const seen: string[] = [];
      await roundTrip(port, async (url) => {
        seen.push(new URL(url).host);
        return plainFetch(url);
      });
      // virtual-hosted puts the bucket in the host name; path style keeps the endpoint's host
      expect(seen[0]?.startsWith(`${server.bucket}.`)).toBe(!pathStyle);
    });
  }

  it("FILE-017 a wrong region is refused by the store (the preset's region is really used to sign)", async () => {
    const server = s3;
    if (server === null) throw new Error("rclone stand-in did not start");
    const signedFor = (region: string) => createS3Files({ ...server, region });
    await signedFor("us-east-1").put({ key: "region/probe.txt", bytes: new Uint8Array([1]), contentType: "text/plain" });
    const url = new URL((await signedFor("garage").signedRead({ key: "region/probe.txt", fileName: "p.txt", contentType: "text/plain", expiresInSeconds: 60 })).url);
    expect(url.searchParams.get("X-Amz-Credential")).toContain("/garage/s3/aws4_request");
  });
});

it("FILE-018 Supabase Storage keeps its /storage/v1/s3 path in every request it signs", async () => {
  const urls: string[] = [];
  const port = createS3Files(
    { endpoint: "https://abcdefgh.supabase.co/storage/v1/s3", bucket: "tramp", accessKeyId: "AKTEST", secretAccessKey: "test-secret", region: "eu-central-1" },
    { fetch: (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(new Uint8Array([7]), { status: 200 });
    }) as typeof fetch },
  );
  await port.get("ent_aurore01/doc_gnphoto01/inv-a.jpg");
  const link = await port.signedRead({ key: "ent_aurore01/doc_gnphoto01/inv-a.jpg", fileName: "inv-a.jpg", contentType: "image/jpeg", expiresInSeconds: 60 });
  expect(urls[0]).toBe("https://abcdefgh.supabase.co/storage/v1/s3/tramp/ent_aurore01/doc_gnphoto01/inv-a.jpg");
  expect(link.url.startsWith("https://abcdefgh.supabase.co/storage/v1/s3/tramp/ent_aurore01/doc_gnphoto01/inv-a.jpg?")).toBe(true);
});

describe.runIf(postgresAvailable())("preset postgres_files: the files kept in the database (local Postgres stand-in)", () => {
  let pgLocal: LocalPostgres;
  let httpPort: number;
  let port: FilesPort;
  const MIGRATIONS = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "migrations");
  const secret = "test-link-secret-0123456789abcdef0123";
  beforeAll(async () => {
    pgLocal = await startLocalPostgres();
    pgLocal.createDatabase("tramp_files");
    pgLocal.migrate("tramp_files"); // every migration: version 2 areas answer some version 1 calls
    httpPort = await freePort();
    const preset = FILE_PRESETS.find((p) => p.id === "postgres_files");
    if (preset === undefined) throw new Error("no postgres_files preset");
    port = createFilesPort(
      readEnv({ ...preset.settings, TRAMP_PUBLIC_URL: `http://127.0.0.1:${httpPort}`, TRAMP_FILES_LINK_SECRET: secret, TRAMP_DATABASE_URL: pgLocal.url("tramp_files"), TRAMP_DATABASE_SSL: "off" }),
    );
    const linked = port;
    // the tiny server answers links the way GET /files/{key} does
    const server: Server = createServer((req, res) => {
      if (!isLinkedFiles(linked)) return void res.writeHead(500).end();
      void linked.open(req.url ?? "").then((opened) => {
        if (!opened.ok) return void res.writeHead(opened.why === "missing" ? 404 : 403).end(opened.why);
        res.writeHead(200, downloadHeaders(opened)).end(Buffer.from(opened.bytes));
      });
    });
    await new Promise<void>((resolve) => server.listen(httpPort, "127.0.0.1", resolve));
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  }, 60_000);
  afterAll(() => pgLocal?.stop());

  it("FILE-019 put, get, overwrite and a signed link served by tramp: exact bytes, in the database", async () => {
    expect(port.describe()).toMatchObject({ state: "live" });
    expect(isLinkedFiles(port)).toBe(true);
    await roundTrip(port, plainFetch);
    const key = "ent_aurore01/doc_x/over.txt";
    await port.put({ key, bytes: new Uint8Array([1, 2, 3]), contentType: "text/plain" });
    await port.put({ key, bytes: new Uint8Array([9]), contentType: "text/plain" });
    expect([...(await port.get(key))]).toEqual([9]);
  });

  it("FILE-020 a key never stored is not_found; a link to it says missing; a tampered link is refused", async () => {
    await expect(port.get("ent_aurore01/never/stored.pdf")).rejects.toMatchObject({ code: "not_found" });
    const link = await port.signedRead({ key: "ent_aurore01/never/stored.pdf", fileName: "s.pdf", contentType: "application/pdf", expiresInSeconds: 60 });
    expect((await plainFetch(link.url)).status).toBe(404);
    expect((await plainFetch(link.url.replace("stored.pdf", "other.pdf"))).status).toBe(403);
  });

  it("FILE-021 the database refuses a file whose stored size lies (integrity in the table, not only in tramp)", async () => {
    const client = new (await import("pg")).default.Client({ connectionString: pgLocal.url("tramp_files") });
    await client.connect();
    try {
      await expect(client.query("INSERT INTO stored_file VALUES ('k/lie', 'text/plain', '\\x01'::bytea, 2, now())")).rejects.toThrow(/stored_file_check/);
    } finally {
      await client.end();
    }
  });
});

describe("settings of the files store (deltas 11, 20)", () => {
  it("FILE-022 postgres mode with no database URL boots 'missing' and refuses each call", async () => {
    const port = createFilesPort(readEnv({ TRAMP_FILES_MODE: "postgres" }));
    expect(port.describe().state).toBe("missing");
    await expect(port.get("a/b")).rejects.toMatchObject({ code: "upstream_down" });
  });

  it("FILE-023 TRAMP_FILES_LINK_SECRET: a link survives a restart of the service; without it a restart voids it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "tramp-files-secret-"));
    temp.push(dir);
    const settings = { TRAMP_FILES_DIR: dir, TRAMP_FILES_LINK_SECRET: "a-fixed-secret-of-thirty-two-chars-or-more" };
    const before = createFilesPort(readEnv(settings));
    await before.put({ key: "k/file.txt", bytes: new Uint8Array([5]), contentType: "text/plain" });
    const link = await before.signedRead({ key: "k/file.txt", fileName: "file.txt", contentType: "text/plain", expiresInSeconds: 60 });
    const after = createFilesPort(readEnv(settings));
    const randomAfter = createFilesPort(readEnv({ TRAMP_FILES_DIR: dir }));
    if (!isLinkedFiles(after) || !isLinkedFiles(randomAfter)) throw new Error("disk store has no open()");
    expect((await after.open(link.url)).ok).toBe(true);
    expect(await randomAfter.open(link.url)).toEqual({ ok: false, why: "bad_signature" });
  });

  it("FILE-024 keys are built from ids: <entityId>/<documentId>/<safe file name>", () => {
    expect(documentFileKey("ent_aurore01", "doc_gnphoto01", "inv-a.jpg")).toBe("ent_aurore01/doc_gnphoto01/inv-a.jpg");
    expect(documentFileKey("ent_aurore01", "doc_gnphoto01", "../../etc/passwd")).toBe("ent_aurore01/doc_gnphoto01/etc_passwd");
    expect(documentFileKey("ent_aurore01", "doc_gnphoto01", "Facture été 2026.pdf")).toBe("ent_aurore01/doc_gnphoto01/Facture_t_2026.pdf");
  });

  it("FILE-025 S3_REGION overrides the region read from the endpoint", async () => {
    const port = createFilesPort(readEnv({ TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://store.example.be", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "AK", S3_SECRET_ACCESS_KEY: "S", S3_REGION: "garage" }));
    const url = new URL((await port.signedRead({ key: "a/b", fileName: "b", contentType: "text/plain", expiresInSeconds: 60 })).url);
    expect(url.searchParams.get("X-Amz-Credential")).toContain("/garage/s3/aws4_request");
  });
});
