# tramp

## What it is, and who it is for

tramp matches every bank payment of a company, or of each company in a group, to its invoice, chases the missing ones, and runs supplier bills through approval and payment. It is an open-source app (MIT) with an iPhone app, a web app, a service and its own Postgres database.

## Run it

The service runs on Node.js 24 with a Postgres database. A route whose code has landed is served; any other route answers 501 `not_built` with its own name (see "What runs today" below).

```
npm install                      # at the repository root (Node.js 24)
cd server && PORT=3210 TRAMP_TODAY=2026-11-17 npx tsx src/main.ts
curl http://127.0.0.1:3210/health          # "degraded" while a connector (bank, mail, invoice reader) is missing
curl http://127.0.0.1:3210/openapi.json    # the interface description, generated from contracts/src/routes.ts
```

The iPhone app: `cd ios && xcodegen generate`, then open `Tramp.xcodeproj` (iOS 18 simulator).

## Prove it

- `npm test` at the root: the service tests, the contract tests among them (served routes equal described routes, in both directions; the organisation model; money, dates, ids; the example data).
- `npm run journeys`: the three signed journeys on the simulator (see `journeys/README.md`).
- The other tests and how to run them: `CONTRIBUTING.md`.

## Where things are

- `docs/`: the contract (`CONTRACT.md`, `CONTRACT-V2.md`), hosting (`HOSTING.md`) and the logo.
- `mockups/`: the drawn colour sheets and the invoice photos that the tests read.
- `contracts/`: the shared shapes (zod schemas), the route table, the generated interface description, the example data. Read `docs/CONTRACT.md` first.
- `server/`: the service (TypeScript, Node.js, Fastify).
- `ios/`: the iPhone app (Swift, SwiftUI).
- `web/`: the web app (React).
- `journeys/`: journey tests.
- `scripts/`: things you run.

## What it does not do

No Android app and no Falco reading. Without a Nexus account, `/health` reports the data mode `photos_and_files_only`.

## What runs today, and what is still being built

- The service: 565 of the contract's 957 routes have their code: all 46 routes of version 1 and 519 of version 2's 911, in 16 areas (approvals, bills intake, bills pay, bills portal, developer, entities, expenses, intake, mobile home, notices, reports, security activity, security roles, sign-in, suppliers, sync). A route of these areas still answers `not_built` when a store or a connection it needs is missing, and the answer names it.
- Still being built: 392 routes of version 2, in 11 areas, answer 501 `not_built`: AI costs, AI helpers, budgets, cash, close, coding, invoices, pay-backs, purchasing, sheets and travel.
- The iPhone app: the version 1 screens (To do, Check the document, Compare, Matched, Paid twice, Ask the supplier, Bills, Bill, Pay, Payment, Group, Rules and people, Connections, Sign in, Sign up).
- The web app: the menu shell and two pages so far (Check the document, Payment).
- Connectors: the bank (a fake, MyBanx through the Nexus platform, or MyBanx read directly with your own key), the invoice reader (a fake, a Nexus AI task, or your own model key) and phone notices (a fake, or Apple push). Supplier mail and sign-in codes are sent for real only with `TRAMP_MAIL_LIVE=yes` and `TRAMP_SENDER_LIVE=yes`.

## Licence

MIT, in `LICENSE`. The five bank and mail logos of the iPhone app are trademarks of their owners and are not under the MIT licence: see `NOTICE`.
