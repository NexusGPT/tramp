import { createHash } from "node:crypto";
import type { ReaderPort } from "../../ports/index.js";
import { FAKE_READER_FIXTURES, NOTHING_READ } from "./fixtures.js";

/**
 * The fake reader (TRAMP_READER_MODE=fake, the default): no outside call, ever.
 * A known fixture photo (same bytes) returns its recorded values; any other file reads nothing.
 */
export function createFakeReader(): ReaderPort {
  return {
    describe: () => ({ state: "fake", note: `reads only the ${FAKE_READER_FIXTURES.size} fixture photos; any other file reads nothing` }),
    read: async (input) => {
      const digest = createHash("sha256").update(input.bytes).digest("hex");
      const known = FAKE_READER_FIXTURES.get(digest);
      return structuredClone(known === undefined ? NOTHING_READ : known.read);
    },
  };
}
