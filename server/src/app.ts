import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ERROR_STATUS, toOpenApiPath } from "@tramp/contracts";
import type { ApiError } from "@tramp/contracts";
import Fastify from "fastify";
import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { addCoreHooks } from "./core/hooks.js";
import { isPoolBusy, POOL_BUSY_RETRY_SECONDS } from "./core/database.js";
import { registerCore, type CoreDatabase } from "./core/index.js";
import { addBodyParsers } from "./core/parsers.js";
import { makeRegistrar } from "./core/registrar.js";
import { ApiFailure } from "./ports/http.js";
import type { Ports, RouteModule, ServerEnv } from "./ports/index.js";
import { requestLogSerializers } from "./core/log-mask.js";

/** Upload limit (docs/CONSTANTS.md MAX_UPLOAD_BYTES): a 10 MB photo grows by a third in base64. */
export const BODY_LIMIT_BYTES = 15 * 1024 * 1024;

export interface BuiltApp {
  app: FastifyInstance;
  /** Every route Fastify serves, as "METHOD /path" in OpenAPI form (HEAD and OPTIONS left out). */
  served: string[];
  /** Route files read from server/src/routes/, by base name. */
  routeFiles: string[];
}

export interface BuildOptions {
  env: ServerEnv;
  ports: Ports;
  /** Defaults to this folder's routes/; tests point it at a scratch copy. */
  routesDir?: string;
  logger?: boolean;
  /**
   * The database main.ts opened through the core (openDatabase), shared with the ports: one pool per service.
   * Absent: the core opens its own (registerCore). Hand-back to server-core: a `db` field on registerCore's deps.
   */
  db?: CoreDatabase | null;
}

const HERE = dirname(fileURLToPath(import.meta.url));

/** The route files present on disk: every *.ts in routes/ (no subfolders, no test files). */
export function listRouteFiles(routesDir: string): string[] {
  return readdirSync(routesDir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts") && !f.includes(".spec."))
    .map((f) => basename(f, ".ts"))
    .sort();
}

function errorBody(code: keyof typeof ERROR_STATUS, message: string, extra?: Omit<ApiError["error"], "code" | "message">): ApiError {
  return { error: { code, message, ...extra } };
}

export async function buildApp(options: BuildOptions): Promise<BuiltApp> {
  const app = Fastify({ logger: options.logger ? { serializers: requestLogSerializers } : false, bodyLimit: BODY_LIMIT_BYTES });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const served: string[] = [];
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const m of methods) {
      if (m === "HEAD" || m === "OPTIONS") continue;
      served.push(`${m} ${toOpenApiPath(route.url)}`);
    }
  });

  app.setErrorHandler((error: FastifyError | ApiFailure, request, reply) => {
    if (error instanceof ApiFailure) {
      const extra: Omit<ApiError["error"], "code" | "message"> = {};
      if (error.fields) extra.fields = error.fields;
      if (error.retryAfterSeconds) extra.retryAfterSeconds = error.retryAfterSeconds;
      return reply.code(ERROR_STATUS[error.code]).send(errorBody(error.code, error.message, extra));
    }
    if (isPoolBusy(error)) {
      request.log.warn({ err: error }, "database pool busy");
      return reply.code(ERROR_STATUS.upstream_down).send(errorBody("upstream_down", "the database is busy: try again in a moment", { retryAfterSeconds: POOL_BUSY_RETRY_SECONDS }));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = error.validation.map((v) => ({ path: v.instancePath || "/", problem: v.message ?? "invalid" }));
      return reply.code(ERROR_STATUS.invalid).send(errorBody("invalid", "the request does not match the contract", { fields }));
    }
    if (error.statusCode === 413 || error.statusCode === 400 || error.statusCode === 415) {
      return reply.code(ERROR_STATUS.invalid).send(errorBody("invalid", error.message));
    }
    request.log.error({ err: error }, "internal error");
    return reply.code(ERROR_STATUS.internal).send(errorBody("internal", error.message));
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(ERROR_STATUS.not_found).send(errorBody("not_found", `no route ${request.method} ${request.url}`)),
  );

  options.ports.files.useClock?.(options.ports.clock); // links signed and checked on the service clock (SYNC-HR-12)
  // The routes folder is read once and handed to the core too, so its version 2 stubs stand only for files absent from THIS folder.
  const routesDir = options.routesDir ?? join(HERE, "routes");
  let db: CoreDatabase | null;
  if (options.db === undefined) db = await registerCore(app, { env: options.env, ports: options.ports, routesDir });
  else {
    db = options.db;
    addCoreHooks(app, { env: options.env, ports: options.ports, db, routesDir });
  }
  addBodyParsers(app);

  const routeFiles = listRouteFiles(routesDir);
  for (const file of routeFiles) {
    const mod: { default?: RouteModule } = await import(pathToFileURL(join(routesDir, `${file}.ts`)).href);
    if (typeof mod.default !== "function") throw new Error(`server/src/routes/${file}.ts has no default export (r: RouteRegistrar) => void`);
    mod.default(makeRegistrar(app, file, { env: options.env, ports: options.ports, db }));
  }

  await app.ready();
  return { app, served: [...new Set(served)].sort(), routeFiles };
}
