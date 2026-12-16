# tramp · journey tests

One test per version 1 journey (J1 to J3 below), driven on the iOS simulator against the seeded local service. Each journey's steps, identifiers and data checks are in `cases/`.

| Journey | Test | Identifiers and data checks |
|---|---|---|
| J1 A payment with no invoice | `ios/TrampUITests/Journeys/J1PaymentNoInvoiceTests.swift` | `cases/J1.md`, `cases/J1.pre.sql`, `cases/J1.post.sql` |
| J2 The same payment, ask the supplier | `ios/TrampUITests/Journeys/J2AskSupplierTests.swift` | `cases/J2.md`, `cases/J2.pre.sql`, `cases/J2.post.sql` |
| J3 A supplier bill to approve and pay | `ios/TrampUITests/Journeys/J3BillApproveAndPayTests.swift` | `cases/J3.md`, `cases/J3.pre.sql`, `cases/J3.post.sql` |

## Run

```
TRAMP_API_URL=http://127.0.0.1:<port> \
TRAMP_DATABASE_URL=postgres://<user>@localhost:5432/<journeys db> \
TRAMP_SEED_CMD='<command that resets the database to the demo seed of 17 Nov 2026>' \
TRAMP_SESSION_CMD='<command that prints a session token for: camille | marc>' \
journeys/run.sh
```

- Without `ios/Tramp.xcodeproj` or `ios/project.yml`, every journey prints `RED: … — app not built yet` and the exit code is 1.
- Per journey: reseed, database check before, the UI test alone, database check after. One line per journey: `GREEN: <id> <name>` or `RED: <id> <name> — <reason>`. Exit 0 only when all three are green.
- Logs, result bundles and screenshots: `_captures/tests-journeys/runs/<time>/`.
- Safety: it refuses to run when `TRAMP_MAIL_LIVE` or `TRAMP_SENDER_LIVE` is `yes`, or when the database is not on this machine.
- A database check fails on any `f` row, on an SQL error (a renamed table or column) and on zero rows read.

## Screen checks that wait on the service

`journeys/screens.sh`, same settings as `run.sh`, drives the classes of `ios/TrampUITests/ServiceScreens/` one by one, each on a fresh seed, with its data checks `cases/screens/<Class>.pre.sql` / `.post.sql` when present: sign-up through Sign-in's `needs_organisation` hand-over, Matched, Paid twice, Group, Rules and people. One line per check, exit 0 only when all are GREEN; logs in `_captures/tests-journeys/screens/<time>/`. For the sign-up check it uninstalls the app (empty Keychain) and, while the check runs, rewrites the stored code of `test.signup@journeys.example` to the test code (the code sink keeps codes in memory only).

Settings used on 15 Dec 2026: `TRAMP_SEED_CMD='cd <repo>/server && npm run -s seed -- --replace-other-companies'` (the sign-up check adds a company), `TRAMP_SESSION_CMD='cd <repo>/server && npm run --silent session --'`, the service started with `TRAMP_TODAY=2026-11-17` and both live mail switches off. The default simulator build signs ad hoc, so the UI-test session opens signed in; never build the journeys with `CODE_SIGNING_ALLOWED=NO`. A tap scrolls the screen first, as a person does. Each run deletes its build folder at the end.

## What the builders must provide

- The accessibility identifiers listed in `cases/J1.md`, `J2.md`, `J3.md`.
- App (test builds only): honour `TRAMP_API_URL`, `TRAMP_UITEST_SESSION` (open signed in with this token), `TRAMP_UITEST_CAMERA_FIXTURE=garage-nordique-invoice`.
- Service: the two commands above (`TRAMP_SEED_CMD`, `TRAMP_SESSION_CMD`), and `/health`.
- Database: the tables and columns the `.sql` checks read, named after the data map stores: `movement(id, counterparty, date)`, `person(id, name)`, `document(id, source)`, `pair(movement_id, document_id, confirmed_by)`, `open_item(id, movement_id, state, asked_date)`, `request(open_item_id, supplier_email, sent_by, sent_at)`, `supplier(id, name)`, `bill(id, supplier_id)`, `approval(bill_id, person_id, step, verdict)`, `payment_order(bill_id, state)`. Values: `document.source = 'photo'`, `open_item.state` in `waiting | late` while open, `approval.verdict = 'approved'`, `payment_order.state = 'handed_to_bank_app'`. If the schema names them differently, the lead amends the `.sql` files once, never the assertions.
- Xcode: scheme `Tramp`, UI test target `TrampUITests` that includes `TrampUITests/Journeys/` (override with `TRAMP_SCHEME`, `TRAMP_UITEST_TARGET`).
