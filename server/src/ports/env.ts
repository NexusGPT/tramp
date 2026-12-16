import { z } from "zod";

/**
 * Every setting the service reads, parsed once at boot (main.ts). Nothing else reads process.env.
 * Keys live in server env only: never in the phone app, never in a response (high-risk row "a key visible").
 */
const yesNo = z.enum(["yes", "no"]).default("no");

export const ServerEnv = z.object({
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3210),
  TRAMP_VERSION: z.string().default("0.1.0-dev"),
  TRAMP_DATABASE_URL: z
    .string()
    .optional()
    .describe("postgres://… of ANY Postgres (Neon, Supabase, self-hosted): docs/HOSTING.md. Open it only through databaseConfig(env)."),
  TRAMP_DATABASE_SSL: z
    .enum(["off", "require", "verify"])
    .optional()
    .describe("off: no TLS · require: TLS, certificate not checked · verify: TLS + certificate checked. Absent: the URL's sslmode, else off on this machine and verify elsewhere."),
  TRAMP_DATABASE_CA: z.string().optional().describe("PEM of the authority to trust with verify (Supabase's, or a self-hosted server's own). Public, not a key."),
  TRAMP_TODAY: z.iso.date().optional().describe("Fixes 'today' (Europe/Brussels) for the demo seed: 2026-11-17."),
  TRAMP_PUBLIC_URL: z.url().optional().describe("Base of signed file links."),
  // switches that keep every build and test away from the outside world (docs/DIGEST.md traps)
  TRAMP_MAIL_LIVE: yesNo.describe("Supplier mail adapter sends for real only with 'yes'. No build or test sets it."),
  TRAMP_SENDER_LIVE: yesNo.describe("Sign-in code sender sends for real only with 'yes'. No build or test sets it."),
  TRAMP_ACCOUNTING_LIVE: yesNo.describe("Accounting connectors call the software only with 'yes'. No build or test sets it."),
  TRAMP_WEBHOOK_LIVE: yesNo.describe("Developer notices are posted to outside addresses only with 'yes'. No build or test sets it."),
  TRAMP_ECB_LIVE: yesNo.describe("The ECB rates adapter reads the public daily feed (read only, no key) only with 'yes'. No build or test sets it."),
  TRAMP_TRUST_PROXY_HEADERS: yesNo.describe("'yes': the proxy in front of tramp sets or strips x-tramp-country, cf-ipcountry and x-tramp-network, so they are read. Otherwise they are ignored."),
  TRAMP_BANK_MODE: z.enum(["fake", "nexus", "mybanx"]).default("fake").describe("fake · nexus: MyBanx through the platform · mybanx: MyBanx read directly with this copy's read-only key."),
  TRAMP_MYBANX_KEYS_DIR: z.string().min(1).optional().describe("Folder holding mybanx-app.key and mybanx-client.key (TRAMP_BANK_MODE=mybanx), read at each sign-in. No default."),
  TRAMP_READER_MODE: z.enum(["fake", "nexus", "own_key"]).default("fake"),
  TRAMP_PUSH_MODE: z.enum(["fake", "apns"]).default("fake"),
  TRAMP_FILES_MODE: z
    .enum(["disk", "s3", "postgres"])
    .default("disk")
    .describe("disk: a folder (dev) · s3: any S3-compatible store · postgres: the files in the database itself (table stored_file)."),
  TRAMP_FILES_DIR: z.string().default("data/files"),
  TRAMP_FILES_LINK_SECRET: z
    .string()
    .min(32)
    .optional()
    .describe("Signs the /files/{key} links of the disk and postgres modes. Absent: a random secret per process (links die at a restart)."),
  TRAMP_SECRET_KEY: z.string().min(32).optional().describe("Seals stored secrets (authenticator seeds, webhook signing secrets): at least 32 characters. Absent: those features answer not_built."),
  // sign in with Google or Microsoft (security-roles.md): a client id and the PATH of its secret file under ~/.tramp-secrets/, never the secret itself
  TRAMP_GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  TRAMP_GOOGLE_CLIENT_SECRET_FILE: z.string().min(1).optional(),
  TRAMP_MICROSOFT_CLIENT_ID: z.string().min(1).optional(),
  TRAMP_MICROSOFT_CLIENT_SECRET_FILE: z.string().min(1).optional(),
  // connector keys: optional; a missing key makes its connector 'missing' and /health 'degraded'
  NEXUS_API_KEY: z.string().optional(),
  NEXUS_BASE_URL: z.url().optional().describe("Absent: https://api.nexusgpt.io (NEXUS_DEFAULT_BASE_URL, server/src/adapters/nexus/)."),
  NEXUS_MYBANX_TOOL_ID: z.string().min(1).optional().describe("The platform's registered MyBanx tool. Absent: the bank adapter looks for the one tool named 'mybanx'."),
  MYBANX_SENDER_EMAIL: z.email().optional().describe("The MyBanx user who approves payments (CreatePayment.senderEmail). Absent: every payment answers 'refused', details to copy."),
  TRAMP_READER_TASK_ID: z.string().min(1).optional().describe("The platform AI task that reads documents (TRAMP_READER_MODE=nexus)."),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.email().optional(),
  READER_MODEL_KEY: z.string().optional(),
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_KEY_P8: z.string().optional(),
  APNS_BUNDLE_ID: z.string().optional(),
  S3_ENDPOINT: z.url().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_REGION: z.string().min(1).optional().describe("Signing region. Absent: read from the endpoint (R2 'auto', s3.<region>.…, else us-east-1)."),
  S3_FORCE_PATH_STYLE: z
    .enum(["yes", "no"])
    .default("yes")
    .describe("yes: <endpoint>/<bucket>/<key> (Supabase Storage, MinIO, Garage, R2) · no: <bucket>.<endpoint host>/<key> (Amazon S3)."),
});
export type ServerEnv = z.infer<typeof ServerEnv>;

/** Parses the environment; an invalid setting stops the boot with the field named. */
export function readEnv(source: NodeJS.ProcessEnv): ServerEnv {
  const parsed = ServerEnv.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`invalid server settings: ${fields}`);
  }
  return parsed.data;
}

/** True when this copy has a Nexus account: bank feed and mailbox search are possible. */
export function hasNexus(env: ServerEnv): boolean {
  return env.NEXUS_API_KEY !== undefined && env.NEXUS_API_KEY.length > 0;
}
