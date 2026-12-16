import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ApiFailure } from "../../ports/index.js";
import type { FilesPort } from "../../ports/index.js";
import { assertKey, attachmentDisposition } from "./keys.js";
import { createLinkSigner, type SignedLinkRefusal } from "./links.js";
import { withSignedLink } from "./service-clock.js";
import { acceptWrite, type AcceptedWrite } from "./write-links.js";

/**
 * The local-disk store (dev, demo, tests). Files live under one folder; a signed read is a link to
 * `<publicUrl>/files/<key>` carrying its expiry and an HMAC of key + expiry + name + type (links.ts).
 * The HMAC secret is TRAMP_FILES_LINK_SECRET when the caller passes it, else random per process.
 */

export type { SignedLinkRefusal } from "./links.js";
export type OpenedLink =
  | { ok: true; key: string; fileName: string; contentType: string; bytes: Uint8Array }
  | { ok: false; why: SignedLinkRefusal | "missing" };

/** A store whose links tramp serves itself (disk, postgres): GET /files/{key} calls `open`. */
export interface LinkedFiles extends FilesPort {
  /** Checks a signed link this store issued and returns the file it names. */
  open(url: string): Promise<OpenedLink>;
  /** PUT /files/{key}: stores the bytes through a one-use write link this store issued (write-links.ts). */
  accept(url: string, bytes: Uint8Array, contentType: string): Promise<AcceptedWrite>;
}
export type DiskFiles = LinkedFiles;

export interface DiskDeps {
  now?: () => Date;
  secret?: Uint8Array;
  log?: (line: string) => void;
}

export function createDiskFiles(input: { dir: string; publicUrl: string }, deps: DiskDeps = {}): DiskFiles {
  const root = path.resolve(input.dir);
  const now = deps.now ?? ((): Date => new Date());
  const links = createLinkSigner({ publicUrl: input.publicUrl, secret: deps.secret ?? randomBytes(32), now });
  const log = deps.log ?? ((line: string) => console.error(line));

  const pathOf = (key: string): string => {
    assertKey(key);
    const full = path.resolve(root, key);
    if (!full.startsWith(root + path.sep)) throw new Error("files: key resolves outside the store folder");
    return full;
  };

  const readKey = async (key: string): Promise<Uint8Array | null> => {
    const full = pathOf(key);
    try {
      return new Uint8Array(await readFile(full));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      log(`files.disk read ${key} failed: ${(err as Error).message}`);
      throw err;
    }
  };

  const store: Omit<LinkedFiles, "getSignedLink"> = {
    // the configured folder only: /health is an open route and the absolute path names the machine
    describe: () => ({ state: "live", note: "local disk store (TRAMP_FILES_DIR)" }),

    async put({ key, bytes }) {
      const full = pathOf(key);
      await mkdir(path.dirname(full), { recursive: true });
      const temp = `${full}.part-${randomBytes(6).toString("hex")}`;
      try {
        await writeFile(temp, bytes);
        await rename(temp, full);
      } catch (err) {
        log(`files.disk write ${key} failed: ${(err as Error).message}`);
        await rm(temp, { force: true });
        throw err;
      }
    },

    async get(key) {
      const bytes = await readKey(key);
      if (bytes === null) throw new ApiFailure("not_found", "no stored file under this key");
      return bytes;
    },

    async signedRead(input) {
      return links.sign(input);
    },

    async open(url) {
      const link = links.check(url);
      if (!link.ok) return link;
      const bytes = await readKey(link.key);
      if (bytes === null) return { ok: false, why: "missing" };
      return { ...link, bytes };
    },
    signedWrite: async (input) => links.signWrite(input),
    accept: async (url, bytes, contentType) => acceptWrite(links, { has: async (k) => (await readKey(k)) !== null, put: (i) => store.put(i) }, { url, bytes, contentType }),
  };
  return withSignedLink(store, { now });
}

/** The headers a route serving an opened link sends. */
export function downloadHeaders(link: { fileName: string; contentType: string }): Record<string, string> {
  return { "content-type": link.contentType, "content-disposition": attachmentDisposition(link.fileName), "cache-control": "private, no-store" };
}
