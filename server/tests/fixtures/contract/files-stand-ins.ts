import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Local stand-ins of the file stores (adapter-files.spec.ts, adapter-files-presets.spec.ts): `rclone serve s3`
 * (a real S3-compatible server that checks every SigV4 signature and link expiry), free ports, plain fetches.
 * Folders and servers a spec opens are listed here and removed by `cleanUpStandIns()`.
 */
export const RCLONE = spawnSync("rclone", ["version"], { encoding: "utf8" }).status === 0;

export const temp: string[] = [];
export const closers: Array<() => Promise<void>> = [];

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export async function plainFetch(url: string): Promise<{ status: number; bytes: Uint8Array; headers: Record<string, string> }> {
  const res = await fetch(url);
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()), headers: Object.fromEntries(res.headers.entries()) };
}

export interface S3Server {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** `host` "[::1]" + pathStyle false = the virtual-hosted stand-in (bucket.localhost resolves to ::1). */
export async function startS3(opts: { host?: string; pathStyle?: boolean } = {}): Promise<S3Server> {
  const dir = await mkdtemp(path.join(tmpdir(), "tramp-files-s3-"));
  temp.push(dir);
  const bucket = "tramp-test";
  await mkdir(path.join(dir, "data", bucket), { recursive: true });
  const config = path.join(dir, "rclone.conf");
  await writeFile(config, "");
  const accessKeyId = `AK${randomBytes(8).toString("hex").toUpperCase()}`;
  const secretAccessKey = randomBytes(24).toString("base64url");
  const port = await freePort();
  const child: ChildProcess = spawn(
    "rclone",
    [
      "serve",
      "s3",
      "--config",
      config,
      "--addr",
      `${opts.host ?? "127.0.0.1"}:${port}`,
      `--force-path-style=${opts.pathStyle === false ? "false" : "true"}`,
      "--auth-key",
      `${accessKeyId},${secretAccessKey}`,
      path.join(dir, "data"),
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  closers.push(async () => {
    child.kill("SIGTERM");
  });
  const endpoint = opts.host === "[::1]" ? `http://localhost:${port}` : `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const up = await fetch(opts.host === "[::1]" ? `http://[::1]:${port}` : endpoint).then(
      () => true,
      () => false,
    );
    if (up) return { endpoint, bucket, accessKeyId, secretAccessKey };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`rclone serve s3 did not start: ${stderr}`);
}

export const allBytes = (): Uint8Array => {
  const b = new Uint8Array(4096 + 17);
  for (let i = 0; i < b.length; i++) b[i] = (i * 31 + 7) % 256;
  return b;
};

export async function cleanUpStandIns(): Promise<void> {
  for (const close of closers) await close();
  for (const dir of temp) await rm(dir, { recursive: true, force: true });
}
