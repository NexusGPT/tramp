import { ApiFailure } from "../../ports/index.js";
import { assertKey } from "./keys.js";
import { createLinkSigner } from "./links.js";
import type { LinkedFiles } from "./disk.js";
import { withSignedLink } from "./service-clock.js";
import { acceptWrite } from "./write-links.js";

/**
 * Files kept in the database itself (TRAMP_FILES_MODE=postgres): table `stored_file`
 * (server/migrations/0002_service_records.sql). For a copy that wants ONE thing to host and back up: any Postgres,
 * no file store. Links are tramp's own (`/files/<key>`, links.ts), like the disk store's.
 * A database that does not answer refuses with upstream_down; the real error goes to the log.
 */

/** The part of a node-postgres Pool (or Client) this store uses. */
export interface SqlClient {
  query(text: string, values: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface PostgresFilesDeps {
  now?: () => Date;
  secret: Uint8Array;
  log?: (line: string) => void;
}

export function createPostgresFiles(input: { sql: SqlClient; publicUrl: string; note?: string }, deps: PostgresFilesDeps): LinkedFiles {
  const now = deps.now ?? ((): Date => new Date());
  const log = deps.log ?? ((line: string) => console.error(line));
  const links = createLinkSigner({ publicUrl: input.publicUrl, secret: deps.secret, now });

  const run = async (what: string, key: string, text: string, values: unknown[]): Promise<Array<Record<string, unknown>>> => {
    try {
      return (await input.sql.query(text, values)).rows;
    } catch (err) {
      log(`files.postgres ${what} ${key}: ${(err as Error).message}`);
      throw new ApiFailure("upstream_down", `the database did not store or return the file (${what})`);
    }
  };

  const read = async (key: string): Promise<Uint8Array | null> => {
    assertKey(key);
    const rows = await run("get", key, "SELECT bytes FROM stored_file WHERE key = $1", [key]);
    const bytes = rows[0]?.bytes;
    if (bytes === undefined) return null;
    if (!(bytes instanceof Uint8Array)) {
      log(`files.postgres get ${key}: bytes column is not binary`);
      throw new ApiFailure("upstream_down", "the database returned the file in an unknown shape");
    }
    return new Uint8Array(bytes);
  };

  const store: Omit<LinkedFiles, "getSignedLink"> = {
    describe: () => ({ state: "live", note: input.note ?? "files kept in the database (table stored_file)" }),

    async put({ key, bytes, contentType }) {
      assertKey(key);
      await run(
        "put",
        key,
        `INSERT INTO stored_file (key, content_type, bytes, size_bytes, stored_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (key) DO UPDATE SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes, size_bytes = EXCLUDED.size_bytes, stored_at = now()`,
        [key, contentType, Buffer.from(bytes), bytes.byteLength],
      );
    },

    async get(key) {
      const bytes = await read(key);
      if (bytes === null) throw new ApiFailure("not_found", "no stored file under this key");
      return bytes;
    },

    async signedRead(link) {
      return links.sign(link);
    },

    async open(url) {
      const link = links.check(url);
      if (!link.ok) return link;
      const bytes = await read(link.key);
      if (bytes === null) return { ok: false, why: "missing" };
      return { ...link, bytes };
    },
    signedWrite: async (input) => links.signWrite(input),
    accept: async (url, bytes, contentType) => acceptWrite(links, { has: async (k) => (await read(k)) !== null, put: (i) => store.put(i) }, { url, bytes, contentType }),
  };
  return withSignedLink(store, { now });
}
