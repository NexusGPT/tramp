import type { ServerEnv } from "./env.js";

/**
 * How tramp opens its database: ANY Postgres (for example Neon, Supabase or self-hosted), chosen by
 * settings only (docs/HOSTING.md). The ONE place that turns the settings into node-postgres options: server-core,
 * the migrations runner and the files store in Postgres all open the database through it.
 *
 * TLS is decided here, never by the URL alone, because node-postgres lets a URL's `sslmode` override the `ssl`
 * option: the URL's ssl parameters are taken out and their meaning moved to `ssl`.
 */
export type DatabaseSsl = "off" | "require" | "verify";

export interface DatabaseConfig {
  connectionString: string;
  ssl: false | { rejectUnauthorized: boolean; ca?: string };
  /** The TLS mode in force, and where it came from (for /health notes and the log; never the URL). */
  sslMode: DatabaseSsl;
  sslFrom: "setting" | "url" | "default";
}

const SSL_PARAMS = ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"];

/** libpq's sslmode words → tramp's three modes. */
function modeOfSslmode(value: string): DatabaseSsl | null {
  switch (value) {
    case "disable":
      return "off";
    case "allow":
    case "prefer":
    case "require":
    case "no-verify":
      return "require";
    case "verify-ca":
    case "verify-full":
      return "verify";
    default:
      return null;
  }
}

function isLocalHost(url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // an empty host is a unix socket (postgres:///db?host=/tmp)
  return host === "" || host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/** null when the copy has no database URL. Throws on a URL that is not postgres:// or postgresql://. */
export function databaseConfig(env: Pick<ServerEnv, "TRAMP_DATABASE_URL" | "TRAMP_DATABASE_SSL" | "TRAMP_DATABASE_CA">): DatabaseConfig | null {
  const raw = env.TRAMP_DATABASE_URL;
  if (raw === undefined || raw.length === 0) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("TRAMP_DATABASE_URL is not a URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error(`TRAMP_DATABASE_URL must start with postgres://, not ${url.protocol}//`);

  const fromUrl = url.searchParams.get("sslmode");
  for (const p of SSL_PARAMS) url.searchParams.delete(p);

  let sslMode: DatabaseSsl;
  let sslFrom: DatabaseConfig["sslFrom"];
  if (env.TRAMP_DATABASE_SSL !== undefined) {
    sslMode = env.TRAMP_DATABASE_SSL;
    sslFrom = "setting";
  } else if (fromUrl !== null && modeOfSslmode(fromUrl) !== null) {
    sslMode = modeOfSslmode(fromUrl) ?? "verify";
    sslFrom = "url";
  } else {
    sslMode = isLocalHost(url) ? "off" : "verify";
    sslFrom = "default";
  }

  const ssl: DatabaseConfig["ssl"] =
    sslMode === "off"
      ? false
      : sslMode === "require"
        ? { rejectUnauthorized: false }
        : { rejectUnauthorized: true, ...(env.TRAMP_DATABASE_CA === undefined ? {} : { ca: env.TRAMP_DATABASE_CA }) };
  return { connectionString: url.toString(), ssl, sslMode, sslFrom };
}
