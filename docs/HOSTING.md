# tramp · hosting

tramp runs on **any Postgres** and **any S3-compatible file store**, chosen by settings, with no code change (several providers: Neon with Supabase file storage, all Supabase, or other choices). A fourth file mode keeps the files in the database itself.

- The presets below are the same as `server/src/ports/hosting.ts` (`DATABASE_PRESETS`, `FILE_PRESETS`). `server/tests/contract.spec.ts` CT-087 fails when one is missing here.
- Each preset is tested against a local stand-in: a throwaway Postgres with TLS (CT-076 to CT-079, FILE-019 to FILE-021) and `rclone serve s3` (FILE-016). No test reaches a hosted provider.
- Open-source options come first. Our first release: **Neon + Supabase Storage**, free plans, opened only at release.
- `<…>` is a value the copy's owner fills in. A secret goes in the host's settings, never in a file or a commit.

## Database presets

| Preset | Open source | Settings | Note |
|---|---|---|---|
| `postgres_self_hosted` Self-hosted Postgres | yes | `TRAMP_DATABASE_URL=postgres://<user>:<password>@<host>:5432/<db>` · `TRAMP_DATABASE_SSL=verify` · `TRAMP_DATABASE_CA=<PEM of the server's authority>` | Same machine or a private network: `TRAMP_DATABASE_SSL=off`. |
| `supabase_postgres` Supabase Postgres | yes | `TRAMP_DATABASE_URL=postgres://postgres.<project>:<password>@<region>.pooler.supabase.com:5432/postgres` · `TRAMP_DATABASE_SSL=verify` · `TRAMP_DATABASE_CA=<Supabase's CA certificate>` | Supabase signs with its own authority (download it from the project's database settings). Without it: `require` (TLS, certificate not checked). |
| `neon` Neon | yes | `TRAMP_DATABASE_URL=postgres://<user>:<password>@<endpoint>.<region>.aws.neon.tech/<db>?sslmode=require` · `TRAMP_DATABASE_SSL=verify` | Neon's certificate comes from a public authority: no CA setting. The URL's `sslmode=require` alone would not check the certificate, so the setting says `verify`. |

How TLS is decided (`databaseConfig`, `server/src/ports/database.ts`, the one place every database user opens it):

1. `TRAMP_DATABASE_SSL` when set: `off` (no TLS) · `require` (TLS, certificate not checked) · `verify` (TLS, certificate checked against the public authorities, or `TRAMP_DATABASE_CA` when set).
2. Else the URL's `sslmode` (`disable` → off; `prefer`, `require` → require; `verify-ca`, `verify-full` → verify).
3. Else `off` for this machine (`localhost`, `127.0.0.1`, a socket) and `verify` for any other host.

The URL's own ssl words are removed before the URL reaches node-postgres, which would otherwise let them override the decision.

## File presets

| Preset | Open source | Settings | Note |
|---|---|---|---|
| `garage` Garage (self-hosted) | yes | `TRAMP_FILES_MODE=s3` · `S3_ENDPOINT=http://<garage host>:3900` · `S3_BUCKET` · `S3_ACCESS_KEY_ID` · `S3_SECRET_ACCESS_KEY` · `S3_REGION=garage` · `S3_FORCE_PATH_STYLE=yes` | `S3_REGION` must equal `s3_region` in garage.toml. |
| `minio` MinIO (self-hosted) | yes | `TRAMP_FILES_MODE=s3` · `S3_ENDPOINT=http://<minio host>:9000` · bucket and keys · `S3_REGION=us-east-1` · `S3_FORCE_PATH_STYLE=yes` | |
| `supabase_storage` Supabase Storage | yes | `TRAMP_FILES_MODE=s3` · `S3_ENDPOINT=https://<project>.supabase.co/storage/v1/s3` · bucket and the project's S3 keys · `S3_REGION=<project region>` · `S3_FORCE_PATH_STYLE=yes` | The endpoint keeps its `/storage/v1/s3` path; tramp signs it in every request (FILE-018). |
| `postgres_files` Files in the database | yes | `TRAMP_FILES_MODE=postgres` · `TRAMP_PUBLIC_URL=https://<tramp address>` · `TRAMP_FILES_LINK_SECRET=<32 or more random characters>` | One thing to host and back up: table `stored_file` (migration 0002). tramp serves the links at `/files/{key}`. Suits a small copy: the database grows with every photo. |
| `cloudflare_r2` Cloudflare R2 | no | `TRAMP_FILES_MODE=s3` · `S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com` · bucket and keys · `S3_REGION=auto` · `S3_FORCE_PATH_STYLE=yes` | |
| `aws_s3` Amazon S3 | no | `TRAMP_FILES_MODE=s3` · `S3_ENDPOINT=https://s3.<region>.amazonaws.com` · bucket and keys · `S3_REGION=<region>` · `S3_FORCE_PATH_STYLE=no` | Amazon addresses a bucket by host name (virtual-hosted style). |

Without `S3_REGION`, the signing region is read from the endpoint: R2 → `auto`, `s3.<region>.…` → that region, anything else → `us-east-1`.

`TRAMP_FILES_MODE=disk` (the default) is for this machine only: files sit in `TRAMP_FILES_DIR` and are lost when a hosted container is replaced.

The named combinations, each one database preset plus one file preset: Neon + Supabase Storage (first release) · all Supabase (`supabase_postgres` + `supabase_storage`) · all self-hosted (`postgres_self_hosted` + `garage` or `minio`, or + `postgres_files`).

## Release steps (deploy-service, docs/CONTRACT-DELTAS.md 18)

1. Run `npm run migrate` (from `server/`) against the copy's database **before the first start of each new version**. Nothing runs it at deploy or at start. It applies `0001`, then `0002`, and each later file once.
2. The hosted copy uses a database preset and an S3 or `postgres_files` preset; never `disk`. Settings go in through `deploy/deploy.sh --forward <NAME>` (names printed, values never).
3. The app stays public: the iPhone app calls it from outside the platform; sign-in happens inside tramp.
4. After wave 3 merges, re-run the keyless boot check on the merged tree (`deploy/replay-dockerfile.sh … --smoke`): adapters in their default `fake` or `sink` mode now report that state, so `--expect-missing` may change.
5. The real deploy waits on an approval of the hosting price.

## What the tests need on a machine or in CI

- `rclone` (the S3 stand-in): FILE-001 fails without it, on purpose.
- `initdb`, `pg_ctl`, `psql` (PostgreSQL 17) and `openssl` (the database stand-in with TLS): without them the preset tests are skipped and say so; CI must install them so they run.
- `pdftotext` (poppler) for PDF-002, PDF-008, PDF-016.
