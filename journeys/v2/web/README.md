# tramp · version 2 web journey tests

One Playwright case per web step of the 23 version 2 journeys: 54 web steps in 19 journeys, cases W2J-001 to W2J-054. The other 4 journeys (NOTE-1, AI-3, ENT-2, APP-1) have no web step; their steps are tested on the iPhone (`ios/TrampUITests/JourneysV2/`).

Each case is written from the step's row only and asserts its "visible result" cell last. Each case stands alone:

1. the demo seed is reset;
2. every earlier step of the journey is replayed in order: a web step through the web app, any other step (iPhone, Slack, extension, a program, a job, the bank) through its stand-in command;
3. the step runs: its arrival ("arrives by"), what the person sees ("sees", where the cell names a value), what the person does ("does"), then the visible result.

A red step therefore makes every later case of its journey red too, and each of those red lines names the replayed step where it failed.

## Run

```
TRAMP_WEB_URL=http://127.0.0.1:<port> \
TRAMP_SEED_CMD='<resets the database to the demo seed of 17 Nov 2026 (npm run seed:v2)>' \
TRAMP_SESSION_CMD='<prints a bearer session token for: marc | camille | ines | ines-lambert | nadia | julie>' \
TRAMP_STEP_CMD='<applies the writes of one non-web step, as its actor: argument = a step id, or "<id>:needs">' \
TRAMP_LINK_CMD='<prints the address a notice, an email or the extension opens: arguments = person, step id>' \
TRAMP_CODE_CMD='<prints the 6-digit code of the last sign-in email to an address, from the mail sink>' \
journeys/v2/run-v2.sh            # every case, as one command
journeys/v2/run-v2.sh --grep W2J-013   # extra arguments go to Playwright
```

- Not runnable from this repository as it stands: the journey list the cases are written from is not in it, so the first check (`check-cases.mjs`) stops with exit 1 and `run-v2.sh` prints one RED line and exits 1. The cases themselves (`*.spec.ts`) are all here.
- Order: the case list is checked against the journey list (`check-cases.mjs`: every web step has exactly one case, no case on a non-web step, ids unique in W2J-001..W2J-199, every earlier step of a journey listed in order), then the settings, then the safety switches, then the runner, then the cases.
- One line per case: `GREEN: W2J-… <step> · <visible result>` or `RED: … — at "<step where it failed>": <first error line>`, then `cases: N · green: N · red: N`. Exit 0 only when every case is green.
- Logs, the results file, screenshots and traces of red cases: `_captures/tests-journeys-web/runs/<time>/`. A green run writes `_captures/tests-journeys-web/.last-pass` (the commit and the log folder).
- Safety: it refuses to run when `TRAMP_MAIL_LIVE` or `TRAMP_SENDER_LIVE` is `yes`, or when a `TRAMP_DATABASE_URL` it is given is not on this machine. No case sends an email: the invite and sign-in emails go to the mail sink, and the code is read from it.
- Headless only, at 1512 x 900, the size every web screen is judged at. One case at a time (one database).
- Optional: `TRAMP_PW_MODULES` (a node_modules folder holding `@playwright/test`; default `web/node_modules`, then `node_modules`), `TRAMP_PW_BROWSER` (chromium by default), `TRAMP_PW_EXECUTABLE` (a browser file), `TRAMP_WAIT_MS` (wait per action and check, default 10000), `TRAMP_CASE_TIMEOUT_MS` (default 240000), `TRAMP_WEB_TOKEN_KEY` (default `tramp.session`).
- Type check: `node_modules/.bin/tsc -p journeys/v2/web/tsconfig.json` once `web/node_modules/@playwright/test` exists.

## What the builders must provide

- **Web app (test builds):** reads its bearer session token from local storage under `tramp.session` (web/src/app/session.ts; another key through `TRAMP_WEB_TOKEN_KEY`), so a case opens signed in as the step's person. The case of SEC-1.3 signs in for real, with the code from the mail sink.
- **Navigation:** the side menu is a `navigation` landmark whose entries are links or buttons named as in the "arrives by" cells (Reports, Budgets, Accounting, Sync, Group, Bills, Invoices, Settings, People, Developer, Developer apps, Sheets, AI cost, Cash forecast). A folded menu keeps these names as accessible names.
- **Controls:** buttons and links carry the names the "does" and "arrives by" cells give (Approve, Pay with your bank, Send for approval, Prepare a top-up, Confirm, Accept split, Sync all, Retry, Close October, New dashboard, Add report, Build, Save, Invite, Send invite, Email me a code, Create app, Create, Add, Accept, Match and close, Submit). Tabs are `tab` roles (Ready, Failed, Drafts, Intake, Provider charges, Bank accounts, Templates, Outflows).
- **Lists:** each item of a list or table is a `row`, `listitem` or `article`, so a case finds "the row that holds DT-2026-121 and €412.00".
- **Commands:** the five commands above. `TRAMP_STEP_CMD` takes every non-web step id of the journeys before their last web step, plus three `<id>:needs` ids for records a web step needs that no listed step makes:
  - `BUD-2.6:needs`: the Delvaux bill paid and its payment read from the bank and paired;
  - `CASH-2.5:needs`: the bank read after CASH-2.4 (both movements) and the next forecast run;
  - `CLOSE-1.7:needs`: October's accruals synced (CLOSE-2.3) and the bank reconciliation matched (CLOSE-3.4).
- **Links:** `TRAMP_LINK_CMD <person> <step id>` answers for the steps that arrive from outside the app: EXP-1.5, TRV-2.4, CASH-2.5, APR-1.3, SEC-1.3 (the invite email), EXT-1.3 (the tab the extension opens).

## Cases

| case | step | screen |
|---|---|---|
| W2J-001 | EXP-1.5 | W5 Review inbox · `exp-w5-review-inbox-web` |
| W2J-002 | PAY-1.4 | 4.9 Pay a batch · `pay-4-9-pay-a-batch-web` |
| W2J-003 | TRV-2.4 | 4.3 Trip page · `trv-4-3-trip-page-web` |
| W2J-004 | BUD-2.6 | W2 Budget · `bud-w2-budget-web` |
| W2J-005 | REP-1.1 | W0 Home · `rep-w0-home-web` |
| W2J-006 | REP-1.2 | W1 Reports home · `rep-w1-reports-home-web` |
| W2J-007 | REP-1.3 | W2 Dashboard · `rep-w2-dashboard-web` |
| W2J-008 | REP-1.4 | W3 Report builder · `rep-w3-report-builder-web` |
| W2J-009 | REP-1.5 | W3 Report builder · `rep-w3-report-builder-web` |
| W2J-010 | REP-1.6 | W4 Drill list · `rep-w4-drill-list-web` |
| W2J-011 | REP-1.7 | version 1's Payment, on the web · `v1-payment-web` |
| W2J-012 | CASH-2.1 | 4.3 Shortfall card and Prepare a top-up · `cash-4-3-shortfall-card-web` |
| W2J-013 | CASH-2.2 | 4.3 Shortfall card and Prepare a top-up · `cash-4-3-shortfall-card-web` |
| W2J-014 | CASH-2.4 | 4.3 Shortfall card and Prepare a top-up · `cash-4-3-shortfall-card-web` |
| W2J-015 | CASH-2.5 | 4.7 Bank movements · `cash-4-7-bank-movements-web` |
| W2J-016 | AIC-4.1 | 4.12 Provider charges · `aic-4-12-provider-charges-web` |
| W2J-017 | AIC-4.2 | 4.12 Provider charges · `aic-4-12-provider-charges-web` |
| W2J-018 | AIC-4.3 | 4.12 Provider charges · `aic-4-12-provider-charges-web` |
| W2J-019 | ACC-3.3 | 4.1 Review list, with the 4.2 Coding panel beside the row · `acc-4-1-review-list-web` |
| W2J-020 | ACC-3.4 | 4.1 Review list · `acc-4-1-review-list-web` |
| W2J-021 | SYNC-2.1 | 4.3 Sync · `sync-4-3-sync-web` |
| W2J-022 | SYNC-2.2 | 4.3 Sync · `sync-4-3-sync-web` |
| W2J-023 | SYNC-2.3 | 4.3 Sync, Synced tab · `sync-4-3-sync-web` |
| W2J-024 | SYNC-2.4 | 4.3 Sync, Failed tab · `sync-4-3-sync-web` |
| W2J-025 | SYNC-2.5 | 4.2 Coding panel of the movement · `acc-4-2-coding-panel-web` |
| W2J-026 | SYNC-2.6 | 4.3 Sync, Failed tab · `sync-4-3-sync-web` |
| W2J-027 | CLOSE-1.1 | W9 Group close · `close-w9-group-close-web` |
| W2J-028 | CLOSE-1.2 | W1 Close of a month · `close-w1-close-of-a-month-web` |
| W2J-029 | CLOSE-1.6 | W1 Close of a month · `close-w1-close-of-a-month-web` |
| W2J-030 | CLOSE-1.7 | W1 Close of a month · `close-w1-close-of-a-month-web` |
| W2J-031 | CLOSE-1.8 | W1 Close of a month · `close-w1-close-of-a-month-web` |
| W2J-032 | BILL-1.2 | 4.1 Bills, Drafts tab · `bill-4-1-bills-web` |
| W2J-033 | BILL-1.3 | 4.2 Bill · `bill-4-2-bill-web` |
| W2J-034 | BILL-1.5 | 4.8 Bill intake, the intake log · `bill-4-8-bill-intake-web` |
| W2J-035 | SUP-1.5 | W2 Supplier · `sup-w2-supplier-web` |
| W2J-036 | PUR-2.3 | 4.12 Bill, purchase order block · `pur-4-12-bill-po-block-web` |
| W2J-037 | PUR-2.4 | 4.12 Bill, purchase order block · `pur-4-12-bill-po-block-web` |
| W2J-038 | INV-2.4 | 4.1 Invoices · `inv-4-1-invoices-web` |
| W2J-039 | APR-1.3 | W1 Approvals inbox · `apr-w1-approvals-inbox-web` |
| W2J-040 | APR-1.4 | W2 Approval panel · `apr-w2-approval-panel-web` |
| W2J-041 | SEC-1.1 | W8 People · `sec-w8-people-web` |
| W2J-042 | SEC-1.2 | W8 People, Invite drawer · `sec-w8-invite-drawer-web` |
| W2J-043 | SEC-1.3 | W1 Sign-in · `sec-w1-sign-in-web` |
| W2J-044 | SEC-1.4 | To do · `v1-to-do-web` |
| W2J-045 | DEV-1.1 | 4.1 Developer apps · `dev-4-1-developer-apps-web` |
| W2J-046 | DEV-1.2 | 4.1 Developer apps, Create app dialog · `dev-4-1-create-app-dialog-web` |
| W2J-047 | DEV-1.3 | 4.2 App, with the one-time secret dialog · `dev-4-2-app-web` |
| W2J-048 | SHEET-1.1 | W1 Sheets · `sheet-w1-sheets-web` |
| W2J-049 | SHEET-1.2 | W3 Link tramp data · `sheet-w3-link-data-web` |
| W2J-050 | SHEET-1.3 | W2 Workbook · `sheet-w2-workbook-web` |
| W2J-051 | SHEET-1.4 | W2 Workbook · `sheet-w2-workbook-web` |
| W2J-052 | SHEET-1.5 | W2 Workbook · `sheet-w2-workbook-web` |
| W2J-053 | SHEET-1.6 | version 1's Payment, on the web · `v1-payment-web` |
| W2J-054 | EXT-1.3 | version 1's Check the document, on the web · `v1-check-the-document-web` |

## Not covered here, on purpose

- The "writes" cells (records read back from the database): these cases check only what a screen shows.
- What Odoo, the bank and the extension popup show (SYNC-2.3 in Odoo, PAY-1.5, CASH-2.4 in Belfius, EXT-1.1, EXT-1.2, EXT-1.4): outside the web app.
- The "on failure" cells: a later wave adds one case per failure cell; the step rows here follow the main path.
