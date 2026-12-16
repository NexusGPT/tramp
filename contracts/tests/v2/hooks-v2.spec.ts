import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ERROR_STATUS } from "../../src/index.js";
import { V2_ROUTES } from "../../src/v2/index.js";

/**
 * SPEC SOURCE: docs/CONTRACT-V2.md "Seams" and 02-REGISTRY.md part 4 "AI" (needs_ai_key, HTTP 409).
 * The core hooks on a version 2 route served by its own route file: the stubs of that file go, a session route
 * still needs a session, an open route skips it, and a V2Failure leaves with its version 2 code.
 * A bare Fastify app with app.ts's error rule stands in for the service (no database).
 */
type Reply = { code(n: number): Reply; send(b: unknown): unknown };
type Req = { headers: Record<string, string | undefined> };
type Fast = {
  route(o: { method: string; url: string; handler: (req: Req, reply: Reply) => Promise<unknown> }): void;
  setErrorHandler(fn: (e: { code?: string; message: string }, req: unknown, reply: Reply) => unknown): void;
  inject(o: { method: string; url: string; headers?: Record<string, string> }): Promise<{ statusCode: number; json(): { error?: { code?: string } } }>;
  ready(): Promise<void>;
  close(): Promise<void>;
};

const src = (p: string) => new URL(`../../../server/src/${p}`, import.meta.url).href;
const dir = mkdtempSync(join(tmpdir(), "tramp-routes-"));
const open = V2_ROUTES.find((r) => r.auth === "open" && r.method === "GET")!;
const session = V2_ROUTES.find((r) => r.auth === "session" && r.file === open.file && r.method === "GET" && !r.path.includes("{"))!;
const other = V2_ROUTES.find((r) => r.file !== open.file && r.method === "GET" && !r.path.includes("{"))!;
let app: Fast;

beforeAll(async () => {
  writeFileSync(join(dir, `${open.file}.ts`), "// stands for the landed route file of this part\n");
  const Fastify = ((await import("fastify")) as unknown as { default: (o?: unknown) => Fast }).default;
  const { addCoreHooks } = (await import(src("core/hooks.ts"))) as { addCoreHooks(a: Fast, d: unknown): void };
  const { V2Failure } = (await import(src("ports/v2/index.ts"))) as { V2Failure: new (c: string, m: string) => Error };
  const { readEnv } = (await import(src("ports/env.ts"))) as { readEnv(e: Record<string, string>): unknown };
  const { buildPorts } = (await import(src("ports/build.ts"))) as { buildPorts(env: unknown): unknown };
  app = Fastify();
  app.setErrorHandler((e, _req, reply) => {
    const code = (e.code ?? "internal") as keyof typeof ERROR_STATUS;
    return reply.code(ERROR_STATUS[code] ?? 500).send({ error: { code, message: e.message } });
  });
  const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
  addCoreHooks(app, { env, ports: buildPorts(env), db: null, routesDir: dir });
  const url = (p: string) => p.replace(/\{([A-Za-z0-9_]+)\}/g, ":$1");
  app.route({ method: open.method, url: url(open.path), handler: async () => { throw new V2Failure("needs_ai_key", "no AI key on this copy"); } });
  app.route({ method: session.method, url: url(session.path), handler: async () => ({ ok: true }) });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the core hooks on a landed version 2 route file", () => {
  it("V2-HK-01 a landed file's stubs are gone: its routes reach its own handlers", async () => {
    const res = await app.inject({ method: open.method, url: open.path.replace(/\{[^}]+\}/g, "x_demo0001") });
    expect(res.statusCode).not.toBe(501);
  });

  it("V2-HK-02 an open version 2 route skips the session check, and V2Failure needs_ai_key leaves as 409 needs_ai_key", async () => {
    const res = await app.inject({ method: open.method, url: open.path.replace(/\{[^}]+\}/g, "x_demo0001") });
    expect(res.statusCode).toBe(409);
    expect(res.json().error?.code).toBe("needs_ai_key");
  });

  it("V2-HK-03 a session version 2 route without a session answers 401 signed_out", async () => {
    const res = await app.inject({ method: session.method, url: session.path });
    expect(res.statusCode).toBe(401);
    expect(res.json().error?.code).toBe("signed_out");
  });

  it("V2-HK-04 the routes of a part that has not landed still answer 501 not_built", async () => {
    const res = await app.inject({ method: other.method, url: other.path });
    expect(res.statusCode).toBe(501);
    expect(res.json().error?.code).toBe("not_built");
  });
});
