# Version 2 journeys on the iPhone: one test per step

The 39 iPhone steps of the 23 version 2 journeys, one XCUITest method each, ids `P2J-001` to `P2J-039` (the range P2J-040 to P2J-099 is free for the later journeys). Written from the journey list only (not part of this copy); each test asserts the step's "visible result" cell, and the "sees" cell where the screen shows it.

- Step list: `P2J-STEPS.tsv` (id, step, test class and method, people, seed checkpoint, arrival, screen).
- Tests: `P2J_<journey>Tests.swift`, helpers in `V2Support.swift` (they reuse `../Journeys/JourneySupport.swift`).
- Runner: `run-v2-phone.sh` (below).

## Run

```
TRAMP_API_URL=http://127.0.0.1:<port> \
TRAMP_DATABASE_URL=postgres://<user>@localhost:5432/<journeys db> \
TRAMP_SEED_V2_CMD='<command>' \
TRAMP_SESSION_CMD='<command that prints a session token for: camille | marc | lucas | ines | nora | julie>' \
ios/TrampUITests/JourneysV2/run-v2-phone.sh [--only P2J-001,P2J-007] [--list]
```

- One line per step: `GREEN: P2J-nnn <step>` or `RED: P2J-nnn <step> — <reason>`; exit 0 only when every step is green.
- Per step: `$TRAMP_SEED_V2_CMD <checkpoint>`, one session per person of the step, then the one test method alone (`-only-testing:TrampUITests/<class>/<method>`).
- The service runs with `TRAMP_TODAY=2026-11-17` and both live mail switches off; the runner refuses a live mail switch and a database that is not on this machine.
- It uses the simulator `tramp-journeys` that `journeys/run.sh` creates, and never creates one. Its build and every step hold `lockf -k /private/tmp/tramp-sim.lock` (override: `TRAMP_SIM_LOCK`), so two parts never share the simulator at once. Logs, result bundles and screenshots: `_captures/tests-journeys-phone/runs/<time>/`; the build folder is removed at the end.

## The seed checkpoints

`$TRAMP_SEED_V2_CMD <step id>` leaves the database as that step starts: the demo group of 17 Nov 2026 (version 1's seed) plus every earlier step of the same journey, web steps and service steps included (for example `BUD-2.4` holds Camille's and Nora's approvals of the Delvaux bill). A step whose way in is the act of the step before it starts from that earlier step's checkpoint and replays it: ACC-3.2 from `ACC-3.1`, ENT-2.3 from `ENT-2.2`, APP-1.3 from `APP-1.2`. ACC-3.1 and CLOSE-1.4 replay version 1's photo and Match and close from the base seed.

What each checkpoint must also hold, beyond the journey's own rows:
- Every person of the step exists with a session: Lucas (employee, Centre Lumen), Inès Lambert (employee, Centre Aurore, manager Camille), Nora (member, budget owner of Aurore / 6130 Transport), Julie (member, Centre Lumen).
- A step whose way in is a notice: that notice is the person's newest notice (`GET /v1/notices`), with the target the step names (PAY-1.3, BUD-2.4, BUD-2.5, CASH-2.3, BILL-1.4, SUP-1.2, AI-3.4, APP-1.1, APP-1.2, APP-1.3).
- Positive controls the tests read: Camille's Home lists Garage Nordique (all of Camille's steps except CLOSE-1.4's result) and Cabinet Alpha (CLOSE-1.4); Camille's Approvals list the Delvaux bill at step 1 of 2 (CASH-2.3).

## Launch settings the app must honour (test builds only)

- Version 1's: `TRAMP_API_URL`, `TRAMP_UITEST_SESSION`, `TRAMP_UITEST_CAMERA_FIXTURE`, launch argument `-TrampUITest YES`.
- **New** `TRAMP_UITEST_OPEN_NEWEST_NOTICE=YES`: once signed in, the app reads the person's newest notice (`GET /v1/notices`) and opens its target through the same code as a tapped push (`PushCenter.open`). It stands for "notice › …" in a step's way in. `PushPayload` must know the version 2 targets these steps open: bill, approval (I2 Approve), budget line (W3), expense (I2 Expense), and To do itself (PAY-1.3).
- **New camera fixtures** for `TRAMP_UITEST_CAMERA_FIXTURE`: `brico-namur-receipt` (PAY-1.2), `hygiena-delivery-note` (PUR-2.2), `cloudline-invoice-cl88214` (ENT-2.2, ENT-2.3), `carrefour-market-receipt` (APP-1.2, APP-1.3); `garage-nordique-invoice` stays (ACC-3.1, CLOSE-1.4). Each fixture picture is plain grey bars (the standing rule against made-up accounting documents); the service's test reader returns the step's read values.
- **New** `TRAMP_UITEST_PHOTO_LIBRARY_FIXTURE=brasserie-du-parc-12nov`: the camera roll holds one photo dated 12 Nov 2026 (EXP-1.2), without the system photo permission dialog.

## What the screens must expose

The test reads each element by its accessibility identifier and compares its visible text (the label, else the value). A row's label carries its visible words, joined. **A state is the element's accessibility value, the contract's own word** (`done`, `met`, `pending`, `paid`, `to_pay`, `submitted`, `dismissed`, `ai`, `none`), so a test does not depend on the screen's wording. Version 1's identifiers stay as in `journeys/cases/J1.md` to `J3.md`.

| Screen | Identifier | Element | Asserted | Steps |
|---|---|---|---|---|
| Home (To do) | `todo.row` | every row; value = its To do kind (e.g. `record_delivery`, `money_in_to_confirm`, `close_task`) | label contains the step's words | most |
| Home | `todo.row.approve` | the Approve button of a row that can be approved in place; label names the row's subject | tappable | PAY-1.3 |
| Home | `todo.action.payBacks` | the Pay-backs action of an employee's Home | opens My pay-backs | PAY-1.1, PAY-1.2 |
| Home | `todo.card.toApprove` | the To approve card | opens Approvals | APR-1.1, APR-1.2 |
| Home | `todo.section` | a section header of Home | "Money in" | INV-2.2 |
| I2 Expense | `expense.screen` · `expense.supplier` · `expense.amount` · `expense.date` | the expense and its payment | equals / contains | EXP-1.1 to 1.4, APP-1.1 to 1.3 |
| I2 Expense | `expense.camera` · `expense.shutter` · `expense.suggestion` · `expense.attach` | camera, shutter, the camera-roll photo proposed (label contains its date), Attach | exist, "12 Nov" | EXP-1.2, APP-1.1 to 1.3 |
| I2 Expense | `expense.requirement.receipt` · `.memo` · `.attendees` | each requirement; value `met` or `missing`; the receipt's label contains "Checked" once checked | value | EXP-1.2 to 1.4, APP-1.2 |
| I2 Expense | `expense.memo` · `expense.memo.suggestion` · `expense.attendees.add` · `expense.attendees.option` · `expense.attendee` | memo field, its suggestion, the attendee book and its rows, an added attendee | contains | EXP-1.3, APP-1.3 |
| I2 Expense | `expense.needs` · `expense.check` · `expense.submit` · `expense.state` | "Needs: receipt, memo", the photo's check result, Submit, the sent line (value `submitted`) | contains / value | EXP-1.4, APP-1.2, APP-1.3 |
| 4.1 My pay-backs | `paybacks.screen` · `paybacks.empty` · `paybacks.new` · `paybacks.new.purchase` · `paybacks.row` (value = state) | | "No pay-backs yet", `pending` | PAY-1.1, PAY-1.2 |
| 4.2 New pay-back | `newpayback.screen` · `newpayback.shutter` · `newpayback.read.supplier` · `.read.total` · `.read.date` · `.read.vat` · `newpayback.account` · `newpayback.account.option` · `newpayback.submit` | | "Brico Namur", "€46.80", "12 Nov", "21%", "Small equipment" | PAY-1.1, PAY-1.2 |
| 4.8 One pay-back | `payback.screen` · `payback.person` · `payback.amount` · `payback.supplier` · `payback.movement` · `payback.state` (value = state) | | "Paid on 18 Nov", `paid`, "Inès Lambert" | PAY-1.6, SEC-1.5 |
| Bill (v1) + W4 budget block | `bill.budget.line` · `bill.budget.plan` · `bill.budget.used` · `bill.budget.thisBill` · `bill.budget.left` | one element per value, label = the drawing's word and the value | "Aurore / 6130 Transport" + "Over by €113.46", "Plan for November" + "€2,000.00", "Used so far" + "€480.00" (then "€2,113.46"), "This bill" + "€1,633.46", "Left after" + "−€113.46" | BUD-2.1, 2.3, 2.4 |
| Bill (v1) | `bill.step.N` | step N; label names its approver; value `done` once given | value | BUD-2, SUP-1.1, AI-3.3 |
| Bill (v1) | `bill.stage` | label as version 1; **value** = the bill's state (`to_pay` …) | value | BILL-1.4, SUP-1.2 |
| Bill (v1) | `bill.number` · `bill.line` (one per line) · `bill.warning.neverPaid` · `bill.supplierChange` · `bill.submit` | | "DT-2026-121", 2 lines; the band "BE34 0019 9471 8821 was never paid. Last paid: BE62 5100 0754 7061." | BILL-1.4, SUP-1, AI-3 |
| 4.2 AI box | `ai.box` · `ai.box.why` · `ai.flag.newBankAccount` (value `dismissed` once dismissed; label shows the reason) · `ai.flag.source` · `ai.flag.dismiss` · `ai.flag.reason` · `ai.flag.reason.save`; `bill.amount` value `ai` when read by the AI | | "new bank account", "1 earlier bill" | AI-3.2, AI-3.3, AI-3.4 |
| W3 My budget lines | `budgetlines.screen` · `budgetlines.alert` · `budgetlines.row` | | "Over the plan", "Aurore / 6130 Transport is at 106% of November"; row "106%" | BUD-2.5 |
| I1 Approvals | `approvals.screen` · `approvals.row` | | "Delvaux Transport & Logistique BVBA", "€1,633.46", "1 of 2" | APR-1.1, CASH-2.3 |
| I2 Approve | `approve.screen` · `approve.subject` · `approve.amount` · `approve.from` · `approve.to` · `approve.reason` · `approve.document` · `approve.warning.newBankAccount` · `approve.step.N` (value `done`) · `approve.approve` · `approve.pay` | after Approve on CASH-2.3 the app returns to Approvals | "€6,012.91", "Lumen", "Aurore", "€500 and more" | CASH-2.3, APR-1.2, AI-3.4 |
| 4.11 Coding (Payment) | `coding.screen` · `coding.account` (value = source, `ai`) · `coding.split` · `coding.line` (one per line) | | "6120"; 2 lines "Aurore €1,000.00", "Lumen €731.40" | ACC-3.1, ACC-3.2 |
| 4.3 Split | `split.screen` · `split.entity.N` · `split.amount.N` (a field; value = amount) · `split.left` · `split.save` (disabled while money is left) | | "€1,000.00", "€731.39", "€0.01 left to split" | ACC-3.2 |
| I1 Close tasks | `closetasks.screen` · `closetasks.row` (value = state) · `closetasks.evidence.note` · `closetasks.markDone` | | 2 rows, "October", `done` | CLOSE-1.5 |
| 4.10 Record a delivery | `delivery.screen` · `delivery.order` · `delivery.ordered` · `delivery.receivedBefore` · `delivery.quantity` · `delivery.photo` · `delivery.shutter` · `delivery.notePhoto` · `delivery.save` · `delivery.orderState` | | "LUM-PO-0007", "40", "0", "Fully received" | PUR-2.1, PUR-2.2 |
| 4.9 Money in | `moneyin.screen` · `moneyin.amount` · `moneyin.payer` · `moneyin.reference` (value `none` when there is none) · `moneyin.suggestion` · `moneyin.apply` · `moneyin.invoice.option` · `moneyin.apply.amount` · `moneyin.apply.confirm` · `moneyin.application` · `moneyin.invoiceOpen` | | "€1,210.00", "AUR-2026-0031" | INV-2.2, INV-2.3 |
| Payment (v1) + 4.7 | `payment.card.originalAmount` | | "$240.00 original" | ENT-2.2 |
| Check the document (v1) + currency line | `check.currency` | | "$240.00" | ENT-2.3 |

## Findings and rulings

How these differences were settled:

1. **PAY-1.1's way in** said "opens the app" for 4.1 My pay-backs, while the journey list (not part of this copy) says "opens the app" reaches only To do (Home). Ruling: keep Home, then Pay-backs; the way in reads "opens the app, then Pay-backs" (`todo.action.payBacks`).
2. **Where the signed journey and the picked drawing word a thing differently, the drawing's wording wins**, and the tests assert the drawing's words: BUD-2.1, 2.3, 2.4 (the budget block: "Plan for November", "Used so far", "This bill", "Left after", "Over by €113.46"), SUP-1.1 and 1.2 (the band "BE34 0019 9471 8821 was never paid. Last paid: BE62 5100 0754 7061."), INV-2.2 (the section "Money in"; the row "no reference · not tied to an invoice · To confirm"), BUD-2.5 (the alert "Over the plan", "Aurore / 6130 Transport is at 106% of November").
3. **CLOSE-1.4**: the phone test checks the phone side only (Garage Nordique leaves Camille's Home); the web journey case covers Marc's 58 of 58. APP-1.3's "Camille's Home gains one expense row" is read on Camille's iPhone Home, before and after.
4. APP-1.1's "sees" is the push on the lock screen, outside the app: the test asserts what the tap opens.
5. "Calls the supplier" (SUP-1.1, APR-1.2, AI-3.2) is a phone call outside tramp: no test action.
