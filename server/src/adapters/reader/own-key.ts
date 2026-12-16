import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";
import type { ReaderPort } from "../../ports/index.js";
import { READER_INSTRUCTIONS, modelAnswerJsonSchema, toReadValues } from "./answer.js";
import { defaultDeps, parseAnswer, postJson, readerDown } from "./upstream.js";
import type { ReaderDeps } from "./upstream.js";

/**
 * Own-key route (TRAMP_READER_MODE=own_key): the copy's owner pays a model provider directly with
 * READER_MODEL_KEY. The provider is Anthropic's Messages API, called over plain HTTPS because the
 * service's dependency list (server/package.json, contract-owned) carries no Anthropic SDK.
 */
export const OWN_KEY_ENDPOINT = "https://api.anthropic.com/v1/messages";
export const OWN_KEY_MODEL = "claude-opus-5-5";
const API_VERSION = "2023-06-01";
/** Server-side fallback: a refused request is re-run on another model inside the same call. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MAX_TOKENS = 16_000;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function mediaBlock(contentType: string, data: string): Record<string, unknown> {
  if (contentType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  if (IMAGE_TYPES.has(contentType)) {
    return { type: "image", source: { type: "base64", media_type: contentType, data } };
  }
  throw new ApiFailure("invalid", `The reader cannot read ${contentType} files. Send a JPEG, PNG or PDF.`, {
    fields: [{ path: "file.contentType", problem: `${contentType} is not readable; send image/jpeg, image/png or application/pdf` }],
  });
}

/** The part of a Messages API answer the reader reads; other fields and block types are ignored, never rejected. */
const MessagesAnswer = z.looseObject({
  stop_reason: z.string().nullable(),
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
});

export function createOwnKeyReader(apiKey: string, deps: ReaderDeps = defaultDeps): ReaderPort {
  return {
    describe: () => ({ state: "live", note: `own model key, ${OWN_KEY_MODEL}` }),
    read: async (input) => {
      const block = mediaBlock(input.contentType, Buffer.from(input.bytes).toString("base64"));
      const body = {
        model: OWN_KEY_MODEL,
        max_tokens: MAX_TOKENS,
        fallbacks: "default",
        system: READER_INSTRUCTIONS,
        output_config: { format: { type: "json_schema", schema: modelAnswerJsonSchema() } },
        messages: [{ role: "user", content: [block, { type: "text", text: `Read this ${input.kind}.` }] }],
      };
      const headers = { "x-api-key": apiKey, "anthropic-version": API_VERSION, "anthropic-beta": FALLBACK_BETA };
      const raw = await postJson(deps, "own_key", OWN_KEY_ENDPOINT, headers, body);
      const answer = MessagesAnswer.safeParse(raw);
      if (!answer.success) return readerDown(deps, "own_key", `not a Messages answer: ${JSON.stringify(raw).slice(0, 500)}`);
      if (answer.data.stop_reason !== "end_turn") {
        return readerDown(deps, "own_key", `stop_reason ${String(answer.data.stop_reason)}: ${JSON.stringify(raw).slice(0, 500)}`);
      }
      const textBlock = answer.data.content.find((b) => b.type === "text" && b.text !== undefined);
      if (textBlock?.text === undefined) return readerDown(deps, "own_key", "the answer holds no text block");
      return toReadValues(parseAnswer(deps, "own_key", textBlock.text));
    },
  };
}
