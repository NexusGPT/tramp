import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A throwaway Postgres for the hosting tests: its own folder, its own port, TLS on with a certificate signed by
 * a test authority made here (CN=localhost). It is the local stand-in of every database preset (self-hosted,
 * Supabase, Neon), never a hosted database. `stop()` stops it by its own folder and deletes the folder.
 */
export interface LocalPostgres {
  port: number;
  /** URL of a database on TCP 127.0.0.1 (TLS possible), as a hosted preset reaches it. */
  url(db: string): string;
  /** The authority that signed the server certificate, and another one that did not. */
  caPem: string;
  wrongCaPem: string;
  psqlFile(db: string, file: string): void;
  /** Every migration of server/migrations, in order (the .down files left out): the schema the service runs on. */
  migrate(db: string): void;
  createDatabase(db: string): void;
  stop(): void;
}

/** The binaries come from PATH (Homebrew on this Mac, the postgresql package on CI). */
export function postgresAvailable(): boolean {
  return ["initdb", "pg_ctl", "psql", "openssl"].every((b) => spawnSync(b, ["--version"], { encoding: "utf8" }).status === 0);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function run(cmd: string, args: string[], cwd: string): void {
  const out = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (out.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${out.status}): ${out.stderr}${out.stdout}`);
}

function makeAuthority(dir: string, name: string): void {
  run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${name}`, "-keyout", `${name}.key`, "-out", `${name}.crt`], dir);
}

const MIGRATIONS = fileURLToPath(new URL("../../../migrations/", import.meta.url));
const MIGRATION_FILES = (): string[] => readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort();

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * A run killed before its afterAll leaves its server running, and each one holds a shared memory segment (this Mac
 * has 32): stop and delete every tramp-pg folder of this temp folder whose owning test process is gone. A folder
 * with no owner file is left alone (it may be one being made right now, or an older run's).
 */
function sweepOrphans(): void {
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith("tramp-pg-")) continue;
    const dir = join(tmpdir(), name);
    let owner: number;
    try {
      owner = Number(readFileSync(join(dir, "owner.pid"), "utf8"));
    } catch {
      continue;
    }
    if (!Number.isInteger(owner) || owner <= 0 || processAlive(owner)) continue;
    spawnSync("pg_ctl", ["-D", join(dir, "data"), "-m", "immediate", "-w", "stop"], { encoding: "utf8" });
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function startLocalPostgres(): Promise<LocalPostgres> {
  sweepOrphans();
  const dir = mkdtempSync(join(tmpdir(), "tramp-pg-"));
  writeFileSync(join(dir, "owner.pid"), String(process.pid));
  const data = join(dir, "data");
  makeAuthority(dir, "test-ca");
  makeAuthority(dir, "wrong-ca");
  writeFileSync(join(dir, "san.ext"), "subjectAltName=DNS:localhost,IP:127.0.0.1\n");
  run("openssl", ["req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-keyout", "server.key", "-out", "server.csr"], dir);
  run("openssl", ["x509", "-req", "-in", "server.csr", "-CA", "test-ca.crt", "-CAkey", "test-ca.key", "-CAcreateserial", "-days", "2", "-extfile", "san.ext", "-out", "server.crt"], dir);
  chmodSync(join(dir, "server.key"), 0o600);
  run("initdb", ["-D", data, "-U", "tramp", "--auth=trust", "--no-locale", "-E", "UTF8"], dir);
  const port = await freePort();
  writeFileSync(
    join(data, "postgresql.auto.conf"),
    [`port = ${port}`, "listen_addresses = '127.0.0.1'", `unix_socket_directories = '${dir}'`, "ssl = on", `ssl_cert_file = '${join(dir, "server.crt")}'`, `ssl_key_file = '${join(dir, "server.key")}'`, "fsync = off", ""].join("\n"),
  );
  run("pg_ctl", ["-D", data, "-l", join(dir, "pg.log"), "-w", "start"], dir);
  const psql = (db: string, args: string[]): void => run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(port), "-U", "tramp", "-d", db, ...args], dir);
  return {
    port,
    url: (db) => `postgres://tramp@127.0.0.1:${port}/${db}`,
    caPem: readFileSync(join(dir, "test-ca.crt"), "utf8"),
    wrongCaPem: readFileSync(join(dir, "wrong-ca.crt"), "utf8"),
    psqlFile: (db, file) => psql(db, ["-f", file]),
    migrate: (db) => {
      for (const f of MIGRATION_FILES()) psql(db, ["-f", join(MIGRATIONS, f)]);
    },
    createDatabase: (db) => psql("postgres", ["-c", `CREATE DATABASE ${db}`]),
    stop: () => {
      try {
        execFileSync("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"], { stdio: "pipe" });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
