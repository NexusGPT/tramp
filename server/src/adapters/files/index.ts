import pg from "pg";
import { ApiFailure, databaseConfig } from "../../ports/index.js";
import type { FilesPort, ServerEnv } from "../../ports/index.js";
import { createDiskFiles, type LinkedFiles } from "./disk.js";
import { linkSecret } from "./links.js";
import { createPostgresFiles, type SqlClient } from "./postgres.js";
import { createS3Files } from "./s3.js";
import { storeTime } from "./service-clock.js";

export { createDiskFiles, downloadHeaders, type DiskFiles, type LinkedFiles, type OpenedLink } from "./disk.js";
export { createS3Files, regionOf, type S3Config } from "./s3.js";
export { createPostgresFiles, type SqlClient } from "./postgres.js";
export { createLinkSigner, linkSecret, LINK_PATH, type LinkSigner } from "./links.js";
export { SIGNED_LINK_SECONDS, MAX_SIGNED_SECONDS, documentFileKey } from "./keys.js";

type FilesEnv = Pick<
  ServerEnv,
  | "HOST"
  | "PORT"
  | "TRAMP_PUBLIC_URL"
  | "TRAMP_FILES_MODE"
  | "TRAMP_FILES_DIR"
  | "TRAMP_FILES_LINK_SECRET"
  | "TRAMP_DATABASE_URL"
  | "TRAMP_DATABASE_SSL"
  | "TRAMP_DATABASE_CA"
  | "S3_ENDPOINT"
  | "S3_BUCKET"
  | "S3_ACCESS_KEY_ID"
  | "S3_SECRET_ACCESS_KEY"
  | "S3_REGION"
  | "S3_FORCE_PATH_STYLE"
>;

/** True for a store whose links tramp serves itself (disk, postgres): GET /files/{key} opens them through it. */
export function isLinkedFiles(port: FilesPort): port is LinkedFiles {
  return "open" in port && typeof port.open === "function";
}

const S3_SETTINGS = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

/** Small: files are read one at a time, beside server-core's own pool. */
const FILES_POOL_MAX = 4;

function refusing(note: string): FilesPort {
  const refuse = async (): Promise<never> => {
    throw new ApiFailure("upstream_down", note);
  };
  return { describe: () => ({ state: "missing", note }), put: refuse, get: refuse, signedRead: refuse, getSignedLink: refuse };
}

/**
 * File storage beside the database, chosen by settings only (docs/HOSTING.md):
 * - `disk` (default): a folder (`TRAMP_FILES_DIR`); links served by tramp at /files/{key}.
 * - `s3`: ANY S3-compatible store: S3_ENDPOINT, S3_BUCKET, keys, optional S3_REGION and S3_FORCE_PATH_STYLE.
 * - `postgres`: the files in the database (table stored_file); links served by tramp. `database` is the pool
 *   server-core already holds; absent, the store opens its own small pool through databaseConfig(env).
 * A missing setting never stops the boot: the port reports 'missing' (/health degraded) and each call refuses
 * with upstream_down.
 */
export function createFilesPort(env: FilesEnv, database?: SqlClient): FilesPort {
  const time = storeTime(); // the service's clock once app.ts hands it over (useClock)
  return Object.assign(storeOf(env, database, time.now), { useClock: time.use });
}

function storeOf(env: FilesEnv, database: SqlClient | undefined, now: () => Date): FilesPort {
  const publicUrl = env.TRAMP_PUBLIC_URL ?? `http://${env.HOST}:${env.PORT}`;
  const secret = linkSecret(env.TRAMP_FILES_LINK_SECRET);
  switch (env.TRAMP_FILES_MODE) {
    case "disk":
      return createDiskFiles({ dir: env.TRAMP_FILES_DIR, publicUrl }, { secret, now });
    case "postgres": {
      if (database !== undefined) return createPostgresFiles({ sql: database, publicUrl }, { secret, now });
      const config = databaseConfig(env);
      if (config === null) return refusing("files kept in the database, but TRAMP_DATABASE_URL is not set");
      let pool: pg.Pool | null = null;
      const sql: SqlClient = {
        query: (text, values) => {
          if (pool === null) {
            pool = new pg.Pool({ connectionString: config.connectionString, ssl: config.ssl, max: FILES_POOL_MAX });
            // an idle connection the database drops (a restart, a pooler timeout) must not stop the service:
            // node-postgres emits it on the pool, and an unheard 'error' event ends the process
            pool.on("error", (err) => console.error(`files.postgres: idle database connection lost: ${err.message}`));
          }
          return pool.query(text, values);
        },
      };
      return createPostgresFiles({ sql, publicUrl, note: `files kept in the database (table stored_file, TLS ${config.sslMode})` }, { secret, now });
    }
    case "s3": {
      const absent = S3_SETTINGS.filter((name) => !env[name]);
      const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
      if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return refusing(`S3 file store not configured: ${absent.join(", ")} missing`);
      return createS3Files({
        endpoint: S3_ENDPOINT,
        bucket: S3_BUCKET,
        accessKeyId: S3_ACCESS_KEY_ID,
        secretAccessKey: S3_SECRET_ACCESS_KEY,
        ...(env.S3_REGION === undefined ? {} : { region: env.S3_REGION }),
        pathStyle: env.S3_FORCE_PATH_STYLE !== "no",
      }, { now });
    }
  }
}
