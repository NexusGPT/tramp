import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ReadValues } from "@tramp/contracts";
import { ApiFailure, readEnv } from "../src/ports/index.js";
import {
  createFakeReader,
  createNexusTaskReader,
  createOwnKeyReader,
  createReaderPort,
  modelAnswerJsonSchema,
  OWN_KEY_MODEL,
  READER_INSTRUCTIONS,
} from "../src/adapters/reader/index.js";
import type { ModelAnswer, ReaderDeps } from "../src/adapters/reader/index.js";

const photo = (name: string): Uint8Array =>
  readFileSync(fileURLToPath(new URL(`../../mockups/journeys/photo/images/${name}`, import.meta.url)));
const jpeg = (bytes: Uint8Array) => ({ kind: "document" as const, bytes, contentType: "image/jpeg", fileName: "invoice.jpg" });
const FAKE_KEY = "test-key-never-real-0000";

/** A model answer as recorded from a reading of the Garage Nordique photo (the shape ModelAnswer fixes). */
function recordedAnswer(over: Partial<ModelAnswer> = {}): ModelAnswer {
  return {
    supplier: { value: "Garage Nordique", confidence: 0.98 },
    invoiceNumber: { value: "GN-0937", confidence: 0.97 },
    total: { value: "1731.40", confidence: 0.99 },
    vat: { value: "300.49", confidence: 0.95 },
    currency: "EUR",
    date: { value: "2026-10-15", confidence: 0.96 },
    dueOn: { value: null, confidence: 0 },
    reference: { value: null, confidence: 0 },
    iban: { value: "BE71 0961 2345 6760", confidence: 0.9 },
    ...over,
  };
}

interface Call { url: string; headers: Record<string, string>; body: Record<string, unknown> }
/** A recorded upstream: answers each POST with the given status and body, keeps every request and log line. */
function recorded(status: number, answer: unknown) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const deps: ReaderDeps = {
    fetch: async (url, init) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(typeof answer === "string" ? answer : JSON.stringify(answer), { status });
    },
    log: (line) => logs.push(line),
  };
  return { deps, calls, logs };
}
const messagesAnswer = (answer: unknown, stop = "end_turn") => ({
  id: "msg_recorded", type: "message", role: "assistant", model: OWN_KEY_MODEL, stop_reason: stop,
  content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(answer) }],
});
const GN_EXPECTED = {
  supplier: "Garage Nordique", invoiceNumber: "GN-0937", total: { cents: 173140, currency: "EUR" }, vat: { cents: 30049, currency: "EUR" },
  date: "2026-10-15", dueOn: null, reference: "GN-0937", iban: "BE71 0961 2345 6760",
  confidence: { supplier: 0.98, total: 0.99, date: 0.96, reference: 0.97 },
};

async function failureOf(p: Promise<unknown>): Promise<ApiFailure> {
  const outcome = await p.then(() => null, (e: unknown) => e);
  expect(outcome).toBeInstanceOf(ApiFailure);
  return outcome as ApiFailure;
}

describe("adapter-reader: fake", () => {
  it("READ-001 the fixture photo inv-a.jpg reads Garage Nordique, 1731.40, 2026-10-15, GN-0937", async () => {
    const read = await createFakeReader().read(jpeg(photo("inv-a.jpg")));
    expect(ReadValues.parse(read)).toEqual(read);
    expect(read.supplier).toBe("Garage Nordique");
    expect(read.total).toEqual({ cents: 173140, currency: "EUR" });
    expect(read.date).toBe("2026-10-15");
    expect(read.reference).toBe("GN-0937");
    expect(read.invoiceNumber).toBe("GN-0937");
    expect(read.vat).toEqual({ cents: 30049, currency: "EUR" });
  });

  it("READ-002 the two other shots of the same sheet read the same values", async () => {
    const a = await createFakeReader().read(jpeg(photo("inv-a.jpg")));
    for (const name of ["inv-b.jpg", "inv-c.jpg"]) expect(await createFakeReader().read(jpeg(photo(name)))).toEqual(a);
  });

  it("READ-003 a file that is not a fixture reads nothing (nulls, confidence 0), even one byte off a fixture", async () => {
    const bytes = new Uint8Array(photo("inv-a.jpg"));
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    const read = await createFakeReader().read(jpeg(bytes));
    expect(read.supplier).toBeNull();
    expect(read.total).toBeNull();
    expect(read.reference).toBeNull();
    expect(read.confidence).toEqual({ supplier: 0, total: 0, date: 0, reference: 0 });
  });

  it("READ-004 a caller that edits a result cannot change the next reading", async () => {
    const reader = createFakeReader();
    const first = await reader.read(jpeg(photo("inv-a.jpg")));
    first.supplier = "tampered";
    expect((await reader.read(jpeg(photo("inv-a.jpg")))).supplier).toBe("Garage Nordique");
  });
});

describe("adapter-reader: own key (recorded model answer)", () => {
  it("READ-010 maps a recorded answer to supplier, number, dates, total, VAT, bank account, reference with confidences", async () => {
    const up = recorded(200, messagesAnswer(recordedAnswer()));
    const read = await createOwnKeyReader(FAKE_KEY, up.deps).read(jpeg(photo("inv-a.jpg")));
    expect(read).toEqual(GN_EXPECTED);
    expect(ReadValues.parse(read)).toEqual(read);
  });

  it("READ-011 sends the photo, the instructions and the answer schema; the key goes in a header only", async () => {
    const up = recorded(200, messagesAnswer(recordedAnswer()));
    const bytes = photo("inv-a.jpg");
    await createOwnKeyReader(FAKE_KEY, up.deps).read(jpeg(bytes));
    const call = up.calls[0];
    expect(call?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(call?.headers["x-api-key"]).toBe(FAKE_KEY);
    expect(JSON.stringify(call?.body)).not.toContain(FAKE_KEY);
    expect(call?.body.model).toBe(OWN_KEY_MODEL);
    expect(call?.body.system).toBe(READER_INSTRUCTIONS);
    expect(call?.body.output_config).toEqual({ format: { type: "json_schema", schema: modelAnswerJsonSchema() } });
    const content = (call?.body.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]?.content;
    expect(content?.[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(bytes).toString("base64") } });
  });

  it("READ-012 a PDF goes as a document block", async () => {
    const up = recorded(200, messagesAnswer(recordedAnswer()));
    await createOwnKeyReader(FAKE_KEY, up.deps).read({ kind: "bill", bytes: new Uint8Array([37, 80, 68, 70]), contentType: "application/pdf", fileName: "b.pdf" });
    const content = (up.calls[0]?.body.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]?.content;
    expect(content?.[0]).toEqual({ type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERg==" } });
  });

  it("READ-013 a HEIC photo is refused as invalid before any outside call", async () => {
    const up = recorded(200, messagesAnswer(recordedAnswer()));
    const failure = await failureOf(createOwnKeyReader(FAKE_KEY, up.deps).read({ ...jpeg(new Uint8Array([1])), contentType: "image/heic" }));
    expect(failure.code).toBe("invalid");
    expect(up.calls).toHaveLength(0);
  });

  it("READ-014 an upstream error answers upstream_down and logs the REAL body, never the key", async () => {
    const up = recorded(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
    const failure = await failureOf(createOwnKeyReader(FAKE_KEY, up.deps).read(jpeg(photo("inv-a.jpg"))));
    expect(failure.code).toBe("upstream_down");
    expect(up.logs.join("\n")).toContain("HTTP 529");
    expect(up.logs.join("\n")).toContain("overloaded_error");
    expect(up.logs.join("\n")).not.toContain(FAKE_KEY);
  });

  it("READ-015 a refusal or a cut answer is upstream_down, never a half-read document", async () => {
    for (const stop of ["refusal", "max_tokens"]) {
      const up = recorded(200, messagesAnswer(recordedAnswer(), stop));
      expect((await failureOf(createOwnKeyReader(FAKE_KEY, up.deps).read(jpeg(photo("inv-a.jpg"))))).code).toBe("upstream_down");
      expect(up.logs[0]).toContain(stop);
    }
  });

  it("READ-016 a network failure is upstream_down with the cause logged", async () => {
    const logs: string[] = [];
    const deps: ReaderDeps = { fetch: async () => { throw new TypeError("fetch failed"); }, log: (l) => logs.push(l) };
    expect((await failureOf(createOwnKeyReader(FAKE_KEY, deps).read(jpeg(photo("inv-a.jpg"))))).code).toBe("upstream_down");
    expect(logs[0]).toContain("fetch failed");
  });
});

describe("adapter-reader: platform AI task (recorded execute answer)", () => {
  const settings = { baseUrl: "https://api.example.test/", apiKey: FAKE_KEY, taskId: "task-1234" };

  it("READ-020 maps a recorded JSON output to the read values", async () => {
    const up = recorded(200, { output: recordedAnswer(), outputType: "json" });
    expect(await createNexusTaskReader(settings, up.deps).read(jpeg(photo("inv-a.jpg")))).toEqual(GN_EXPECTED);
    expect(up.calls[0]?.url).toBe("https://api.example.test/public/v1/skills/tasks/task-1234/execute");
    expect(up.calls[0]?.headers["api-key"]).toBe(FAKE_KEY);
    expect(up.calls[0]?.body).toEqual({
      input: { kind: "document", fileName: "invoice.jpg", contentType: "image/jpeg", fileBase64: Buffer.from(photo("inv-a.jpg")).toString("base64") },
    });
  });

  it("READ-021 a text output holding the JSON is read the same", async () => {
    const up = recorded(200, { output: JSON.stringify(recordedAnswer()), outputType: "text" });
    expect(await createNexusTaskReader(settings, up.deps).read(jpeg(photo("inv-a.jpg")))).toEqual(GN_EXPECTED);
  });

  it("READ-022 an output of the wrong shape, prose, or none is upstream_down with the cause logged", async () => {
    for (const answer of [{ output: { supplier: "Garage Nordique" }, outputType: "json" }, { output: "I could not read it", outputType: "text" }, { outputType: "json" }]) {
      const up = recorded(200, answer);
      expect((await failureOf(createNexusTaskReader(settings, up.deps).read(jpeg(photo("inv-a.jpg"))))).code).toBe("upstream_down");
      expect(up.logs).toHaveLength(1);
    }
  });
});

describe("adapter-reader: mapping of a model answer", () => {
  const readWith = async (over: Partial<ModelAnswer>) =>
    createOwnKeyReader(FAKE_KEY, recorded(200, messagesAnswer(recordedAnswer(over))).deps).read(jpeg(new Uint8Array([1])));

  it("READ-030 a printed structured reference wins over the invoice number", async () => {
    const read = await readWith({ reference: { value: "+++090/1122/33417+++", confidence: 0.8 } });
    expect(read.reference).toBe("+++090/1122/33417+++");
    expect(read.confidence.reference).toBe(0.8);
  });

  it("READ-031 European or thousands-separated amounts are not guessed: '1.731,40' and '1,731.40' read null", async () => {
    for (const value of ["1.731,40", "1,731.40", "€1731.40", "-12.00", "1731.405", ""]) {
      const read = await readWith({ total: { value, confidence: 0.9 } });
      expect(read.total, value).toBeNull();
      expect(read.confidence.total, value).toBe(0);
    }
    expect((await readWith({ total: { value: "1731.4", confidence: 0.9 } })).total).toEqual({ cents: 173140, currency: "EUR" });
    expect((await readWith({ total: { value: "0.01", confidence: 0.9 } })).total).toEqual({ cents: 1, currency: "EUR" });
  });

  it("READ-032 amounts in another currency are not read (never converted)", async () => {
    const read = await readWith({ currency: "USD" });
    expect(read.total).toBeNull();
    expect(read.vat).toBeNull();
    expect(read.confidence.total).toBe(0);
  });

  it("READ-033 a date or IBAN that is not well formed reads null", async () => {
    const read = await readWith({ date: { value: "15/10/2026", confidence: 0.9 }, dueOn: { value: "2026-02-30", confidence: 0.9 }, iban: { value: "not an iban", confidence: 0.9 } });
    expect(read.date).toBeNull();
    expect(read.confidence.date).toBe(0);
    expect(read.dueOn).toBeNull();
    expect(read.iban).toBeNull();
  });

  it("READ-034 confidences are held to 0..1 and a blank value has confidence 0", async () => {
    const read = await readWith({ supplier: { value: "  ", confidence: 0.9 }, total: { value: "10.00", confidence: 7 }, date: { value: "2026-10-15", confidence: -1 } });
    expect(read.supplier).toBeNull();
    expect(read.confidence).toEqual({ supplier: 0, total: 1, date: 0, reference: 0.97 });
  });
});

describe("adapter-reader: choice of route and health", () => {
  const env = (extra: Record<string, string>) => readEnv({ ...extra });

  it("READ-040 the default mode is the fake", async () => {
    const port = createReaderPort(env({}));
    expect(port.describe().state).toBe("fake");
    expect((await port.read(jpeg(photo("inv-a.jpg")))).supplier).toBe("Garage Nordique");
  });

  it("READ-041 own_key without a key is 'missing' and a read is upstream_down; it is 'live' with one, and building it calls nothing", async () => {
    const up = recorded(200, {});
    const missing = createReaderPort(env({ TRAMP_READER_MODE: "own_key" }), up.deps);
    expect(missing.describe().state).toBe("missing");
    expect((await failureOf(missing.read(jpeg(new Uint8Array([1]))))).code).toBe("upstream_down");
    expect(createReaderPort(env({ TRAMP_READER_MODE: "own_key", READER_MODEL_KEY: FAKE_KEY }), up.deps).describe().state).toBe("live");
    expect(up.calls).toHaveLength(0);
  });

  it("READ-042 nexus mode without a task id setting is 'missing', and the service still builds the port", async () => {
    const port = createReaderPort(env({ TRAMP_READER_MODE: "nexus", NEXUS_API_KEY: FAKE_KEY }));
    expect(port.describe().state).toBe("missing");
    expect(port.describe().note).not.toContain(FAKE_KEY);
  });

  it("READ-043 the answer schema sent to a model closes every object and names every field required", () => {
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      const o = node as Record<string, unknown>;
      expect(o).not.toHaveProperty("$schema");
      for (const banned of ["minimum", "maximum", "minLength", "maxLength"]) expect(o).not.toHaveProperty(banned);
      if (o.type === "object") {
        expect(o.additionalProperties).toBe(false);
        expect(Object.keys(o.properties as object).sort()).toEqual([...(o.required as string[])].sort());
      }
      Object.values(o).forEach(walk);
    };
    walk(modelAnswerJsonSchema());
  });
});
