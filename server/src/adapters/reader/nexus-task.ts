import { z } from "zod";
import type { ReaderPort } from "../../ports/index.js";
import { toReadValues } from "./answer.js";
import { defaultDeps, parseAnswer, postJson, readerDown } from "./upstream.js";
import type { ReaderDeps } from "./upstream.js";

/**
 * Platform route (TRAMP_READER_MODE=nexus): one Nexus AI task reads the file.
 * The task (multimodal, JSON output = ModelAnswer, prompt = READER_INSTRUCTIONS) is created by the
 * nexus-connectors lane; this adapter only executes it:
 *   POST {NEXUS_BASE_URL}/public/v1/skills/tasks/{taskId}/execute, header `api-key`, body { input }
 *   answer { output: <object|text>, outputType: "json"|"text" }
 * The input shape below is what the task's input schema must declare.
 */
export interface NexusTaskSettings {
  baseUrl: string;
  apiKey: string;
  taskId: string;
}

/** The execute answer's envelope; `output` is checked by parseAnswer. */
const ExecuteAnswer = z.looseObject({ output: z.unknown(), outputType: z.string().optional() });

export function createNexusTaskReader(settings: NexusTaskSettings, deps: ReaderDeps = defaultDeps): ReaderPort {
  const url = `${settings.baseUrl.replace(/\/+$/, "")}/public/v1/skills/tasks/${encodeURIComponent(settings.taskId)}/execute`;
  return {
    describe: () => ({ state: "live", note: "platform AI task" }),
    read: async (input) => {
      const body = {
        input: {
          kind: input.kind,
          fileName: input.fileName,
          contentType: input.contentType,
          fileBase64: Buffer.from(input.bytes).toString("base64"),
        },
      };
      const raw = await postJson(deps, "nexus", url, { "api-key": settings.apiKey }, body);
      const answer = ExecuteAnswer.safeParse(raw);
      if (!answer.success || answer.data.output === undefined || answer.data.output === null) {
        return readerDown(deps, "nexus", `execute answered without an output: ${JSON.stringify(raw).slice(0, 500)}`);
      }
      return toReadValues(parseAnswer(deps, "nexus", answer.data.output));
    },
  };
}
