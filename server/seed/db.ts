import pg from "pg";
import { databaseConfig } from "../src/ports/database.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";

/**
 * The database of the seed scripts, opened the one way tramp opens it (databaseConfig, docs/DIGEST.md trap 15).
 * The seed REPLACES every row, so it runs only on a database of this machine (localhost, 127.0.0.1, ::1 or a unix
 * socket), the same rule journeys/run.sh applies: a hosted database is refused before any statement runs.
 */
export function seedEnv(): ServerEnv {
  // The seed is a script beside main.ts: it reads its settings through the one parser of the service.
  return readEnv(process.env);
}

export function isLocalDatabase(url: string): boolean {
  const u = new URL(url);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const socket = u.searchParams.get("host");
  if (host === "") return socket === null || socket.startsWith("/");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export async function openSeedDatabase(env: ServerEnv): Promise<pg.Client> {
  const config = databaseConfig(env);
  if (config === null) throw new Error("TRAMP_DATABASE_URL is not set: the seed needs the database it resets");
  if (!isLocalDatabase(config.connectionString)) {
    throw new Error("refused: the seed replaces every row, and TRAMP_DATABASE_URL is not a database of this machine");
  }
  const client = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
  // A dropped connection must end the script with its reason, never as an unhandled event.
  client.on("error", (err) => {
    console.error(`database connection error: ${err.message}`);
    process.exitCode = 1;
  });
  await client.connect();
  return client;
}
