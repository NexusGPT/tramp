# Contributing to tramp

tramp lives at https://github.com/NexusGPT/tramp (MIT licence). Issues and pull requests are welcome there.

## Set up

- Node.js 24 and npm. At the repository root: `npm ci`.
- For the tests that need a database: the Postgres command-line tools (`initdb`, `pg_ctl`, `psql`) and `openssl` on your PATH. Some tests also use `pdftotext`, `zip` and `unzip`; the S3 tests run only when `rclone` is installed.

## Run the checks

| What | Command |
|---|---|
| Type checks (contracts, server, web) | `npm run typecheck` |
| Contract tests | `cd server && npx vitest run ../contracts/tests tests/contract*.spec.ts` |
| All service tests (the contract tests included) | `npm test` |
| Web tests | `npm --workspace web run test` |
| Web build | `npm --workspace web run build` |
| iPhone app | `cd ios && xcodegen generate`, open `Tramp.xcodeproj`, run the tests in Xcode |

Database tests start their own throwaway Postgres when the tools above are on your PATH. With `TRAMP_DATABASE_URL` set to a Postgres server where tests may create databases, the tests that read it create their scratch databases there.

The tests never send mail: `TRAMP_MAIL_LIVE` and `TRAMP_SENDER_LIVE` stay `no`. All test data is invented.

## After a change to the contract

The interface description and the two clients are generated. Regenerate them in this order, then commit the results:

```
npm --workspace contracts run openapi     # contracts/openapi.json
npm --workspace web run api               # web/src/api/schema.d.ts
node scripts/gen-ios-client.mjs           # ios/Tramp/API/Generated/
node scripts/gen-ios-client.mjs --check   # exits 1 when the iPhone client is out of date
```

## Continuous integration

`.github/workflows/test.yml` runs on every push and pull request: on Linux the type checks, the contract tests and the service tests against a Postgres service container; on Windows the type checks and the web build.
