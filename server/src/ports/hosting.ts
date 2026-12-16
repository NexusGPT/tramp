/**
 * The hosting presets (several providers: Neon with Supabase file storage, all
 * Supabase, or other choices). A preset is only SETTINGS: tramp runs on any Postgres and any
 * S3-compatible store with no code change. docs/HOSTING.md lists the same presets, open-source options first,
 * and server/tests run each one against a local stand-in (contract.spec.ts, adapter-files.spec.ts).
 * `<…>` marks a value the copy's owner fills in; secrets are never written here.
 */
export interface HostingPreset {
  id: string;
  name: string;
  openSource: boolean;
  /** The settings of the preset; `<…>` = to fill. */
  settings: Readonly<Record<string, string>>;
  note: string;
}

export const DATABASE_PRESETS: readonly HostingPreset[] = [
  {
    id: "postgres_self_hosted",
    name: "Self-hosted Postgres",
    openSource: true,
    settings: { TRAMP_DATABASE_URL: "postgres://<user>:<password>@<host>:5432/<db>", TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: "<PEM of the server's authority>" },
    note: "On the same machine or a private network: TRAMP_DATABASE_SSL=off. Elsewhere: verify, with the server's own authority in TRAMP_DATABASE_CA.",
  },
  {
    id: "supabase_postgres",
    name: "Supabase Postgres",
    openSource: true,
    settings: { TRAMP_DATABASE_URL: "postgres://postgres.<project>:<password>@<region>.pooler.supabase.com:5432/postgres", TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: "<Supabase's CA certificate, from the project's database settings>" },
    note: "Supabase signs its database certificate with its own authority: verify needs that certificate; without it, require (TLS, certificate not checked).",
  },
  {
    id: "neon",
    name: "Neon",
    openSource: true,
    settings: { TRAMP_DATABASE_URL: "postgres://<user>:<password>@<endpoint>.<region>.aws.neon.tech/<db>?sslmode=require", TRAMP_DATABASE_SSL: "verify" },
    note: "Neon's certificate is signed by a public authority: verify works with no CA setting. The URL's sslmode=require alone would not check the certificate.",
  },
];

export const FILE_PRESETS: readonly HostingPreset[] = [
  {
    id: "garage",
    name: "Garage (self-hosted)",
    openSource: true,
    settings: { TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "http://<garage host>:3900", S3_BUCKET: "<bucket>", S3_ACCESS_KEY_ID: "<key id>", S3_SECRET_ACCESS_KEY: "<secret>", S3_REGION: "garage", S3_FORCE_PATH_STYLE: "yes" },
    note: "S3_REGION must equal garage.toml's s3_region (Garage's default: garage).",
  },
  {
    id: "minio",
    name: "MinIO (self-hosted)",
    openSource: true,
    settings: { TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "http://<minio host>:9000", S3_BUCKET: "<bucket>", S3_ACCESS_KEY_ID: "<key id>", S3_SECRET_ACCESS_KEY: "<secret>", S3_REGION: "us-east-1", S3_FORCE_PATH_STYLE: "yes" },
    note: "MinIO answers path style by default.",
  },
  {
    id: "supabase_storage",
    name: "Supabase Storage",
    openSource: true,
    settings: { TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://<project>.supabase.co/storage/v1/s3", S3_BUCKET: "<bucket>", S3_ACCESS_KEY_ID: "<S3 access key id>", S3_SECRET_ACCESS_KEY: "<S3 secret>", S3_REGION: "<project region, e.g. eu-central-1>", S3_FORCE_PATH_STYLE: "yes" },
    note: "The endpoint keeps its /storage/v1/s3 path; tramp signs it as part of every request. Our first release: Neon + this.",
  },
  {
    id: "postgres_files",
    name: "Files in the database",
    openSource: true,
    settings: { TRAMP_FILES_MODE: "postgres", TRAMP_PUBLIC_URL: "https://<tramp address>", TRAMP_FILES_LINK_SECRET: "<32 or more random characters>" },
    note: "One thing to host and back up. Files sit in table stored_file; tramp serves their links itself at /files/{key}. Suits a small copy (a database grows with every photo).",
  },
  {
    id: "cloudflare_r2",
    name: "Cloudflare R2",
    openSource: false,
    settings: { TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://<account id>.r2.cloudflarestorage.com", S3_BUCKET: "<bucket>", S3_ACCESS_KEY_ID: "<key id>", S3_SECRET_ACCESS_KEY: "<secret>", S3_REGION: "auto", S3_FORCE_PATH_STYLE: "yes" },
    note: "R2 signs as region auto.",
  },
  {
    id: "aws_s3",
    name: "Amazon S3",
    openSource: false,
    settings: { TRAMP_FILES_MODE: "s3", S3_ENDPOINT: "https://s3.<region>.amazonaws.com", S3_BUCKET: "<bucket>", S3_ACCESS_KEY_ID: "<key id>", S3_SECRET_ACCESS_KEY: "<secret>", S3_REGION: "<region>", S3_FORCE_PATH_STYLE: "no" },
    note: "Amazon addresses a bucket by host name (virtual-hosted style).",
  },
];
