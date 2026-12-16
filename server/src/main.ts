import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { connectionDirectoryOf, openDatabase, type CoreDatabase } from "./core/index.js";
import { startJobs } from "./jobs/index.js";
import { buildPorts } from "./ports/build.js";
import { NO_LINKS } from "./ports/connections.js";
import { readEnv, type ServerEnv } from "./ports/env.js";
import type { Ports } from "./ports/index.js";

export interface Service {
  app: FastifyInstance;
  ports: Ports;
  /** The ONE pool of this service (null without TRAMP_DATABASE_URL). */
  db: CoreDatabase | null;
  stop(): Promise<void>;
}

/**
 * Boots the service with ONE database pool, opened through the core (openDatabase → databaseConfig: TLS from
 * the settings). The same pool serves the core's checks, the connection directory (each mailbox and bank call
 * names its own link's credential, read at each call) and the files store in postgres mode. Nothing connects
 * at boot: the service starts with no database, bank, mail or reader reachable, and /health says 'degraded'.
 */
export async function startService(env: ServerEnv, options: { logger?: boolean } = {}): Promise<Service> {
  const db = openDatabase(env, (message, err) => console.error(`${message}: ${err.message}`));
  const ports = buildPorts(env, db === null ? { connections: NO_LINKS } : { connections: connectionDirectoryOf(db), database: db.pool });
  let app: FastifyInstance | null = null;
  try {
    ({ app } = await buildApp({ env, ports, db, logger: options.logger ?? false }));
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    // the app owns the pool once built (its onClose ends it); before that, end it here
    if (app === null) await db?.close();
    else await app.close();
    throw error;
  }
  const listening = app;
  const stopJobs = startJobs({ env, ports, db }); // the same one pool; the app's onClose ends it
  let stopping: Promise<void> | null = null;
  return {
    app: listening,
    ports,
    db,
    stop: () => {
      stopping ??= (async () => {
        stopJobs();
        await listening.close();
      })();
      return stopping;
    },
  };
}

async function main(): Promise<void> {
  const service = await startService(readEnv(process.env), { logger: true });
  process.once("SIGINT", () => void service.stop());
  process.once("SIGTERM", () => void service.stop());
}

/** True when this file is the program (tsx src/main.ts, node --import tsx src/main.ts), not an import. */
function isEntry(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
