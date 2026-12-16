import { ApiFailure } from "../../ports/index.js";
import { ModelAnswer } from "./answer.js";

/** What the model routes need from the outside world; tests pass a recorded fetch and a log they read. */
export interface ReaderDeps {
  fetch: typeof fetch;
  /** One line per upstream failure, carrying the REAL status and body (never a key, never the document). */
  log: (line: string) => void;
}

export const defaultDeps: ReaderDeps = {
  fetch: (input, init) => fetch(input, init),
  log: (line) => console.error(line),
};

/** How long one reading may take before the reader counts as down. */
export const READER_TIMEOUT_MS = 90_000;
const LOGGED_BODY_CHARS = 2000;

/** The reader did not answer usefully: log the real cause, answer the contract's upstream_down (502). */
export function readerDown(deps: ReaderDeps, route: string, cause: string): never {
  deps.log(`reader.${route} upstream_down: ${cause.slice(0, LOGGED_BODY_CHARS)}`);
  throw new ApiFailure("upstream_down", "The document reader did not answer. Try again in a few minutes.");
}

/** POSTs a JSON body; returns the parsed JSON of a 2xx answer, else logs the real body and throws upstream_down. */
export async function postJson(deps: ReaderDeps, route: string, url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(READER_TIMEOUT_MS),
    });
  } catch (error) {
    return readerDown(deps, route, `no answer: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
  }
  const raw = await response.text();
  if (!response.ok) return readerDown(deps, route, `HTTP ${response.status}: ${raw}`);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return readerDown(deps, route, `HTTP ${response.status} with a body that is not JSON: ${raw}`);
  }
}

/** Validates a model's answer against ModelAnswer; a wrong shape is the reader being down, never a guess. */
export function parseAnswer(deps: ReaderDeps, route: string, candidate: unknown): ModelAnswer {
  let value = candidate;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return readerDown(deps, route, `answer is text, not JSON: ${value}`);
    }
  }
  const parsed = ModelAnswer.safeParse(value);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return readerDown(deps, route, `answer does not fit the reader schema: ${problems}`);
  }
  return parsed.data;
}
