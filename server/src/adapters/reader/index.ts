import type { ReaderPort, ServerEnv } from "../../ports/index.js";
import { ApiFailure, hasNexus } from "../../ports/index.js";
import { createFakeReader } from "./fake.js";
import { createOwnKeyReader } from "./own-key.js";
import { defaultDeps } from "./upstream.js";
import type { ReaderDeps } from "./upstream.js";

export { createFakeReader } from "./fake.js";
export { createOwnKeyReader, OWN_KEY_MODEL } from "./own-key.js";
export { createNexusTaskReader } from "./nexus-task.js";
export type { NexusTaskSettings } from "./nexus-task.js";
export { ModelAnswer, READER_INSTRUCTIONS, modelAnswerJsonSchema, toReadValues } from "./answer.js";
export { FAKE_READER_FIXTURES, NOTHING_READ } from "./fixtures.js";
export type { ReaderDeps } from "./upstream.js";

/** A reader that is not configured: /health says 'missing', a read answers upstream_down (the service still boots). */
function missingReader(note: string, deps: ReaderDeps): ReaderPort {
  return {
    describe: () => ({ state: "missing", note }),
    read: async () => {
      deps.log(`reader.read upstream_down: ${note}`);
      throw new ApiFailure("upstream_down", "The document reader is not set up on this copy.");
    },
  };
}

/**
 * The document reader behind ONE port (R-003), chosen by TRAMP_READER_MODE. Building it calls nothing
 * outside: a missing setting makes the connector 'missing', never a failed boot.
 */
export function createReaderPort(env: ServerEnv, deps: ReaderDeps = defaultDeps): ReaderPort {
  switch (env.TRAMP_READER_MODE) {
    case "fake":
      return createFakeReader();
    case "own_key": {
      const key = env.READER_MODEL_KEY;
      return key !== undefined && key.length > 0 ? createOwnKeyReader(key, deps) : missingReader("own_key mode needs READER_MODEL_KEY", deps);
    }
    case "nexus":
      // The platform route needs the reader task's id, and the settings (server/src/ports/env.ts) have no
      // field for it yet: handed back to the contract lane. createNexusTaskReader is ready for that setting.
      return missingReader(
        hasNexus(env) ? "nexus mode needs the reader AI task id setting (not in the settings yet)" : "nexus mode needs NEXUS_API_KEY and the reader AI task id",
        deps,
      );
  }
}
