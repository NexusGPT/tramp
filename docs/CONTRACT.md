# tramp · the contract

Frozen at wave 0 by the contract lane, 15 Dec 2026. Every later lane builds AGAINST this file and `contracts/`.
**Where a lane brief and this file (or `docs/DIGEST.md`) disagree, this file wins: follow it and report the conflict.**
A change to any shape here is a contract change: it goes back to the contract lane (see "## Changing the contract").

Contract version **0.2.1** (second pass, 15 Dec 2026; 0.2.1 adds the bank-return page `GET /payments/done`): the 20 items of `docs/CONTRACT-DELTAS.md`, each applied or answered in `docs/lanes/contract-2.result.md`.

## Journey-test requirements (journeys/run.sh and journeys/cases/, frozen)

The merged journey tests rely on these. The names below are the contract's names: the `.sql` files in `journeys/cases/` need no change. Nobody changes what they assert.

| # | Requirement | Frozen where | Owner of the work |
|---|---|---|---|
| JR1 | Test builds only: the app opens signed in with `TRAMP_UITEST_SESSION` and calls `TRAMP_API_URL`; launch argument `-TrampUITest YES`. A release build ignores all three. | `LaunchSetting` in `ios/Tramp/App/FeatureRegistry.swift` | ios-shell |
| JR2 | Test builds only: with `TRAMP_UITEST_CAMERA_FIXTURE=garage-nordique-invoice` the Payment shutter returns the photo `mockups/journeys/photo/images/inv-a.jpg` instead of the camera. | `LaunchSetting.cameraFixture`, `LaunchSetting.garageNordiqueFixture` | ios-payment (bundles the photo in its own folder) |
| JR3 | `TRAMP_SEED_CMD` resets the database to the demo seed, today 2026-11-17: `npm --prefix <repo>/server run seed` (script `seed` → `server/seed/index.ts`). | `server/package.json` | seed |
| JR4 | `TRAMP_SESSION_CMD camille` / `marc` prints ONE session token on stdout and nothing else: `npm --prefix <repo>/server run --silent session --` (script `session` → `server/seed/session.ts`, argument camille or marc). | `server/package.json` | seed (uses server-core's session) |
| JR5 | `GET /health` answers 200 without a session (run.sh checks it before any journey). | route table `getHealth`, `server/src/routes/health.ts` | contract (built) |
| JR6 | Xcode scheme `Tramp`; UI test target `TrampUITests` whose sources include `ios/TrampUITests/Journeys/`. | `ios/project.yml` | contract (built, test build succeeds) |
| JR7 | Tables and columns read by the checks: `movement(id, counterparty, date)` · `person(id, name)` · `document(id, source)` · `pair(movement_id, document_id, confirmed_by)` · `open_item(id, movement_id, state, asked_date)` · `request(open_item_id, supplier_email, sent_by, sent_at)` · `supplier(id, name)` · `bill(id, supplier_id)` · `approval(bill_id, person_id, step, verdict)` · `payment_order(bill_id, state)`. Values: `document.source = 'photo'`; `open_item.state` is `'waiting'` or `'late'` while open (`'closed'` after a match); `approval.verdict = 'approved'`; `payment_order.state = 'handed_to_bank_app'`. | "## Stores and columns" (snake_case of the schema fields; enum values as stored strings) | migrations |
| JR8 | Seed rows: exactly one Garage Nordique movement dated 2026-10-17 (counterparty starting "Garage Nordique"), with one open item in state waiting or late and no pair; no request on it with `sent_at` on 2026-11-17; exactly one bill of a supplier named "Delvaux Transport…", with no approval and no payment order; one person whose name starts with "Camille" and one with "Marc". | this row | seed |
| JR9 | After Send on Ask the supplier, the app shows Payment again (`payment.chase` then contains "Asked today"). | `docs/CAPABILITY-CONTRACT.md` CC15 | ios-ask-supplier, ios-shell (router) |
| JR10 | `bill.pay` is not on screen until every approval of the bill exists (stage `to_pay`). | CC22, CC25; `BillDetail.payment` is null before `to_pay` | ios-bill |
| JR11 | After Pay with your bank: `pay.state` contains "bank"; `pay.payWithBank` is gone or disabled (one tap, one payment order). | CC26 | ios-pay |

## Where the contract lives

| What | Where | Import |
|---|---|---|
| Every schema (zod 4) and the type derived from it | `contracts/src/` | `import { Money, BillsApi, … } from "@tramp/contracts"` |
| The 15 store records | `contracts/src/stores.ts` | `Organisation`, `Entity`, `Person`, … `EventLog`, and `STORES` |
| The organisation model (roles, scope, entities in scope, lone mode, rights) | `contracts/src/organisation-model.ts` | `entitiesInScope`, `isLonePersonMode`, `isGroupShown`, `can`, `RIGHTS` |
| The request and response shape of every route | `contracts/src/api/<group>.ts` | `AuthApi`, `OrganisationApi`, `EntitiesApi`, `MovementsApi`, `RequestsApi`, `DuplicatesApi`, `BillsApi`, `PaymentsApi`, `SettingsApi`, `ExportApi`, `DevicesApi`, `ServiceApi` |
| Views shared by several screens (To do row, document check, waiting summary…) | `contracts/src/api/views.ts` | `TodoItem`, `DocumentCheck`, `WaitingSummary`, `MatchedShare`, … |
| THE ROUTE TABLE (the source of the interface description) | `contracts/src/routes.ts` | `ROUTES`, `ROUTE_FILES`, `USE_CASES` |
| The interface description, generated | `contracts/openapi.json` (`npm run openapi`) and `GET /openapi.json` | the iPhone client is generated from it |
| The arithmetic of the shared numbers | `contracts/src/shared-numbers.ts` | `sumMoney`, `percentHalfUp`, `waitingOf`, `formatEuro` |
| Example data the screens are built against | `contracts/examples/<operationId>.<variant>.json` | each one parses against its route's response (`contracts/tests/examples.spec.ts`) |
| Connector ports, settings, the route registrar, the use-case context | `server/src/ports/` | `BankPort` … `PdfPort`, `Clock`, `ServerEnv`, `RouteRegistrar`, `UseCaseContext`, `ApiFailure` |
| The platform link of each mailbox and bank account (never a fallback) | `server/src/ports/connections.ts` | `platformLinkOf`, `directoryOf`, `ConnectionDirectory`; `buildPorts(env, { connections })` |
| How tramp opens its database, and the hosting presets | `server/src/ports/database.ts`, `server/src/ports/hosting.ts`, `docs/HOSTING.md` | `databaseConfig`, `DATABASE_PRESETS`, `FILE_PRESETS` |
| The one door to the Nexus platform (mail and bank) | `server/src/adapters/nexus/` | `createNexusTransport`, `executeAction`, `NEXUS_DEFAULT_BASE_URL`, `PLATFORM_CALL_TIMEOUT_MS` |
| The date window, matching-run rules, records beside the stores | `contracts/src/date-window.ts`, `contracts/src/matching-run.ts`, `contracts/src/service-records.ts` | `paymentInWindow`, `MATCHING_RUN_DAYS`, `applyMatchingRun`, `uncertainMovements`, `DeviceRegistration`, `TapToken`, `SignInLockout` |
| The screens' seam (features, routes, accessibility identifiers) | `ios/Tramp/App/FeatureRegistry.swift` | `Feature`, `AppRoute`, `A11yID`, `LaunchSetting` |

Rule: a schema is written once, the type is `z.infer` of it. No hand-written interface beside a schema.

## Money

- Integer cents plus the currency: `{ "cents": 173140, "currency": "EUR" }` is €1,731.40. Never a float, never a string, never negative.
- A bank movement's direction is its own field (`direction: "out" | "in"`); its amount is always positive. A sum of Money is a sum of non-negative integers and stays exact.
- In the database a Money field `x` is two columns: `x_cents` (bigint) and `x_currency` (text, 'EUR').
- Display, one rule: `formatEuro` → `€7,706.13` (euro sign first, comma thousands, dot cents). A screen may set the cents in a smaller type, but the accessibility label carries the whole amount in one string (`todo.waitingTotal` = `€7,706.13`).
- Version 1 is EUR only (`currency: z.literal("EUR")`). Another currency is refused at the boundary, never converted.

## Dates

- A calendar date is ISO 8601 `YYYY-MM-DD`, read in **Europe/Brussels** (`2026-10-17`). A month is `YYYY-MM`.
- An instant is ISO 8601 with its offset, written by tramp in Europe/Brussels: `2026-11-17T09:12:00+01:00`. An instant without an offset is refused.
- "Today" comes from the service clock (`server/src/ports/clock.ts`), never from the phone. `TRAMP_TODAY=2026-11-17` fixes it for the demo seed.
- "N days" between two dates counts Brussels calendar days: Garage Nordique paid 2026-10-17, today 2026-11-17 → 31 days.

## Ids

Every id is `<prefix>_` then 6 to 40 lowercase letters or digits. The prefix names the store:

| Store | Prefix | Store | Prefix | Store | Prefix |
|---|---|---|---|---|---|
| organisation | `org_` | movement | `mv_` | supplier | `sup_` |
| entity | `ent_` | document | `doc_` | bill | `bill_` |
| person | `per_` | pair | `pair_` | approval | `apr_` |
| connection | `con_` | open_item | `oi_` | payment_order | `po_` |
| request | `req_` | duplicate | `dup_` | event_log | `evt_` |

An id with the wrong prefix is `invalid` at the boundary (a `doc_` id where a `mv_` is expected never reaches a query).

## Errors

One body for every error: `{ "error": { "code", "message", "fields"?, "retryAfterSeconds"? } }` (`ApiError`).

| Code | HTTP | When | Screen wording (`ERROR_WORDING`) |
|---|---|---|---|
| `not_found` | 404 | the record does not exist, **or it belongs to another organisation, or to an entity outside the person's scope** | We could not find this. |
| `not_allowed` | 403 | the person's role may not do this (`RIGHTS`), the creator approves their own bill, a pay before every approval, a sign-in lockout (with `retryAfterSeconds`) | You cannot do this. |
| `conflict` | 409 | the record changed state in the meantime (a second Pay, an approval on a reset bill) | Someone changed this in the meantime. Pull to refresh. |
| `invalid` | 400 | the input breaks the contract; `fields` names each wrong field | Some details are not right. |
| `upstream_down` | 502 | the bank, mailbox, reader or sender did not answer | The bank or mailbox is not answering. Try again in a few minutes. |
| `needs_organisation` | 409 | `openSession` with a right code for an email that has no organisation yet; the code is NOT used up, the app opens First set-up and `createOrganisation` uses it (contract 0.2.3, lead's ruling 15 Dec) | This email has no organisation yet. Create one to start. |
| `signed_out` | 401 | transport: no or expired session on a `session` route | Please sign in again. |
| `not_built` | 501 | transport: a wave-0 stub. **None may remain at release** | This part of tramp is not built yet. |
| `internal` | 500 | transport: a defect of tramp; the log carries the real error | Something went wrong on our side. Try again. |

A use case refuses by throwing `new ApiFailure(code, message)` (`server/src/ports/http.ts`); `server/src/app.ts` turns it into the body and status. Out-of-scope data answers `not_found` with the same body as a record that does not exist: never `not_allowed`, which would confirm the record exists.

## The three nulls

On every write body: an **absent** field = leave unchanged; `null` = clear the value (only where the schema says `.nullable()`); a value = set it. Example: `PATCH /v1/bills/{billId}` with `{}` changes nothing, with `{ "reference": null }` clears the reference. A field that cannot be cleared is not nullable in its body schema, so `null` there is `invalid`, never "unchanged".

## Organisation model

From `docs/PRD.md` "## Organisation model".

- **One organisation > one or more entities > people.** tramp serves one organisation per copy. An entity is a subsidiary, a centre, or the company itself. The organisation picks its word for an entity at sign-up (`entityWordSingular` / `entityWordPlural`, default Company / Companies; the demo group: Centre / Centres); every screen uses it.
- **Roles:** `member` (works the entities of the invite), `finance_lead` (all entities, second approval, rules, people, entities), `accountant` (all entities, read and month export only).
- **Scope:** a member's scope is the whole organisation or named entities (at least one). A finance lead and an accountant ALWAYS see every entity: the type `Access` cannot express a finance lead or accountant with named entities.
- **ONE function, `entitiesInScope(person, entities)`**, gives the entity ids a person may see: only entities of the person's own organisation; a removed person gets none. server-core computes it once per call (`UseCaseContext.session.entityIds`) and **every query filters on it**. A record of another organisation, or of an entity outside that list, answers `not_found`.
- **Rights:** `RIGHTS` in `organisation-model.ts` is the total table role × action, checked by server-core before the use case (each route names its action in the route table). Per-record rules come after (the creator, the step-2 finance lead: domain-approval).
- **Lone-person mode** = exactly ONE active person who can approve (members and finance leads count; an accountant, an invited person who never signed in and a removed person do not). `isLonePersonMode(people)`, computed at each call, never stored. Then that person holds every role (`can` opens every action to them), the second approval and the creator rule are off, and the Bill screen says "You approve alone" (`ApprovalState.mode = "alone"`).
- **A second approver joins:** bills already approved stay approved; every bill not yet approved needs the full chain from then on.
- **In a team, a bill at or above the entity's threshold** needs a second approval from a finance lead who did NOT add it. If the only finance lead added it, the bill waits: `ApprovalState.mode = "blocked_needs_second_finance_lead"`, the screen says "needs a second finance lead" and offers Invite. The creator is never let through to unblock it.
- **Group** (screen and menu entry) exists only when the organisation has two or more entities: `isGroupShown(entityCount)`; `GET /v1/group` answers `{ "shown": false, "reason": "single_entity" }` otherwise. Group rows are the entities in the person's scope.
- **Sign-up:** `POST /v1/organisation` (open, carries the email code) creates the organisation, its first entity and the person as `finance_lead` with the whole organisation, in lone mode.

## Stores and columns

Table = the store name, singular snake_case. Column = the field name in snake_case. `entityId` is `entity_id` with a foreign key to `entity` on every table holding entity data; `entity` carries `organisation_id`. The data map's word "centre" is `entity_id` everywhere.

| Store (schema) | Table | Notes the migrations lane must keep |
|---|---|---|
| organisation (`Organisation`) | `organisation` | `entity_word_singular`, `entity_word_plural` |
| entity (`Entity`) | `entity` | `organisation_id` FK; `bank_accounts` jsonb (`BankAccount[]`); `approval_threshold_cents`; `chase_remind_every_days`, `chase_hand_over_after_days`; `sheet_language` ('fr' default, 0002) |
| person (`Person`) | `person` + link `person_entity(person_id, entity_id)` | `access` is stored as `role`, `whole_organisation` (bool) and the link rows; **unique (`organisation_id`, `lower(email)`)**: one person per email in an organisation, case ignored; journeys read `person(id, name)` |
| connection (`Connection`) | `connection` | `nexus_credential_id`, `shared_mailbox_user_id` (mailbox only), `bank_account_iban` (bank only), all nullable (0002) |
| movement (`Movement`) | `movement` | journeys read `movement(id, counterparty, date)`; unique (`bank_account_iban`, `bank_id`); `structured_reference` (12 digits), `free_text`, `bank_transaction_code`, `execution_date`, all nullable (0002) |
| document (`Document`) | `document` | `read` jsonb (`ReadValues`); journeys read `document(id, source)`, `source = 'photo'` |
| pair (`Pair`) | `pair` | journeys read `pair(movement_id, document_id, confirmed_by)`; `state` in sure, uncertain, confirmed, rejected; `candidate_group` nullable; **unique (`movement_id`, `document_id`)** (0002) |
| open item (`OpenItem`) | `open_item` | **unique (`movement_id`)**: one open item per movement; journeys read `open_item(id, movement_id, state, asked_date)`; `reason` is the columns `reason_code`, `reason_note`, `reason_set_by`, `reason_set_at`, `reason_decision`, `reason_decided_by`, `reason_decided_at` |
| request (`SupplierRequest`) | `request` | journeys read `request(open_item_id, supplier_email, sent_by, sent_at)` |
| duplicate (`Duplicate`) | `duplicate` | `shared_fields` text[] |
| supplier (`Supplier`) | `supplier` | `organisation_id` FK (a supplier belongs to the organisation, not one entity); `email_domains`, `known_ibans` text[]; journeys read `supplier(id, name)` |
| bill (`Bill`) | `bill` | journeys read `bill(id, supplier_id)` |
| approval (`Approval`) | `approval` | journeys read `approval(bill_id, person_id, step, verdict)`; `warnings_shown` text[] |
| payment order (`PaymentOrder`) | `payment_order` | **unique (`bill_id`)**: one bill makes at most one payment order; id at most 35 characters (SEPA end-to-end id, 0002); journeys read `payment_order(bill_id, state)`, `state = 'handed_to_bank_app'` |
| event log (`EventLog`) | `event_log` | append-only: no UPDATE, no DELETE; one row per write, naming person, action (the operationId), record |

Enum values are stored as the schema's literal strings (`'photo'`, `'waiting'`, `'approved'`, `'handed_to_bank_app'`…). The sign-in library's own tables sit beside these and are not part of the contract.

A field added after 0001 is optional on the way in and read with a default at the load boundary (`.default(...)` in its schema): a row written before it existed parses, never crashes (`contracts/tests/contract-second-pass.spec.ts` CT-067 to CT-070).

### Records beside the stores (0002, `contracts/src/service-records.ts`)

Natural keys, no id prefix, never returned by a route. `docs/DATA-MAP.md` owes each a row (checked by hand).

| Record | Table | Key and rules |
|---|---|---|
| `DeviceRegistration` | `device_registration` | (`person_id`, `device_id`); **unique (`push_token`)**: a token belongs to one person; `environment` sandbox or production kept per phone |
| `TapToken` | `tap_token` | `token_sha256` (only the hash is stored); one use: a send sets `used_at` in its own transaction; refused once used, expired, or for another person or movement (C17) |
| `SignInLockout` | `sign_in_lockout` | `email` in lower case; 5 wrong codes, then locked 15 minutes (C13, C14); a right code clears it |
| (files of `TRAMP_FILES_MODE=postgres`) | `stored_file` | `key`; `size_bytes = octet_length(bytes)` checked by the table |

## Shared numbers

Each number below has ONE definition. Screens never recompute it from another number.

### 1. Waiting (To do "Waiting on you · 6 items · €7,706.13", entity summary, each Group row)

The rows of "waiting" are, for a set of entity ids `E` (the entities in scope, narrowed by the entity chip):

1. **document**: each `open_item` of an entity in `E` with `state` in (`waiting`, `late`), plus (`handed_over`, `reason_pending`) for a finance lead and for entity and Group rows; not the second movement of an undecided `duplicate`, and not a movement with an `uncertain` pair. Amount = the movement's amount.
2. **bill**: each `bill` of an entity in `E` in stage `to_approve`. In a person's To do: only the bills where that person may give the current step (`ApprovalState.youMayApprove`, domain-approval). In entity and Group rows: all of them. Amount = the bill total.
3. **paid_twice**: each `duplicate` of an entity in `E` with `verdict IS NULL`. Amount = the repeated amount, counted ONCE.
4. **pair**: each MOVEMENT of an entity in `E` with at least one `pair` in state `uncertain`, ONCE, however many candidates it has (a candidate = one document, or the pairs sharing one `candidate_group`). Amount = the movement's amount. The row names the lowest pair id and carries `candidateCount` (`uncertainMovements`, `contracts/src/matching-run.ts`).

`count` = number of rows · `total` = `sumMoney` of the row amounts · `lateCount` = document rows in state `late` plus bill rows past their due date · `oldestPaidOn` = the earliest payment date among document rows. To do's four cards are the same rows grouped by kind (always in the order document, bill, paid_twice, pair). Group's top total is the sum of its rows. `shareOfWaitingPercent` = `percentHalfUp(row total cents, group total cents)`.

The one query that selects rows 1, 3 and 4 (row 2 adds the domain-approval verdict per bill):

```sql
-- $1 = entity ids in scope (text[]), $2 = true for a finance lead or an entity/Group row
SELECT 'document' AS kind, o.entity_id, m.id AS record_id, m.amount_cents AS cents, (o.state = 'late') AS late, m.date AS paid_on
FROM open_item o JOIN movement m ON m.id = o.movement_id
WHERE o.entity_id = ANY($1)
  AND (o.state IN ('waiting','late') OR ($2 AND o.state IN ('handed_over','reason_pending')))
  AND NOT EXISTS (SELECT 1 FROM duplicate d WHERE d.verdict IS NULL AND d.second_movement_id = o.movement_id)
  AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = o.movement_id AND p.state = 'uncertain')
UNION ALL
SELECT 'paid_twice', d.entity_id, d.id, m.amount_cents, false, m.date
FROM duplicate d JOIN movement m ON m.id = d.second_movement_id
WHERE d.entity_id = ANY($1) AND d.verdict IS NULL
UNION ALL
SELECT 'pair', m.entity_id, min(p.id), m.amount_cents, false, m.date
FROM pair p JOIN movement m ON m.id = p.movement_id
WHERE m.entity_id = ANY($1) AND p.state = 'uncertain'
GROUP BY m.id, m.entity_id, m.amount_cents, m.date
UNION ALL
SELECT 'bill', b.entity_id, b.id, b.total_cents, false, NULL
FROM bill b
WHERE b.entity_id = ANY($1) AND b.stage = 'to_approve';
```

To do for Camille equals Group's Aurore row whenever Camille may act on every waiting row of Aurore (true on the demo seed: 6 rows, €7,706.13). The seams lane checks it.

### 2. Matched share (To do ring "94% matched", Matched ring, each Group row)

For a month `M` (Brussels calendar) and entity ids `E`: `total` = movements of `E` with `direction = 'out'` and `date` in `M`; `matched` = those with a pair in state `sure` or `confirmed`, or with an `open_item` in state `closed` (closed by a match, or by an approved reason, including tramp's own bank-fee and own-transfer reasons). `percent` = `percentHalfUp(matched, total)`, null when `total` is 0. Demo: 60 of 64 → 94.

```sql
-- $1 = entity ids (text[]), $2 = first day of the month, $3 = first day of the next month
SELECT count(*) AS total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
                           OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
FROM movement m
WHERE m.entity_id = ANY($1) AND m.direction = 'out' AND m.date >= $2 AND m.date < $3;
```

To do shows the current month (the drawn label "this cycle 26 Oct – 1 Dec" is replaced by the month; see "## Interpretations").

### 3. Other numbers

- **Days since payment** = today − movement date (Brussels days). "31 days late" on To do and Payment.
- **Days left before hand-over** = hand-over date − today, where the hand-over date = the open item's `openedOn` + the entity's `chaseHandOverAfterDays` (domain-chase owns the dates; this is only the displayed difference).
- **Bill steps**: 1 below the entity's `approvalThreshold`, 2 at or above it (€499.99 → 1 step, €500.00 → 2), 1 in lone mode.

## Matching runs (docs/CONTRACT-DELTAS.md 1 to 3)

- **Inputs.** A run reads EVERY movement and document of the entity dated within the last `MATCHING_RUN_DAYS` (90 = C28 + C30), documents already paired included; never only the new movements (the paid-twice rules only see sure pairs of the same run). A document with no read total or date is left out.
- **Movement parts.** The rules read `structuredReference` (12 digits), `freeText`, `bankTransactionCode` (the bank-fee rule) and `executionDate` (the payment date when known, else `date`). The bank adapter fills them when its bank gives them; a row without them reads null and the rules fall back to `reference` and `date`.
- **A person's decision wins** (`applyMatchingRun`): a confirmed or rejected pair is never changed or removed; a movement with a confirmed pair, or closed by a reason a person approved, gets no proposal; a rejected (movement, document) is never proposed again, and a group holding it is dropped whole. Tramp's own pairs the run proposes again keep their id; the others are removed.
- **Several candidates, one open item.** An uncertain movement keeps its ONE open item; each candidate is one pair, or 2 to 3 pairs sharing a `candidateGroup`. Waiting counts the movement once (shared number 1, row 4). `GET /v1/movements/{id}` lists `candidates`, best first; confirm or reject acts on a whole candidate, and confirming one rejects the other candidates of the movement in the same write.
- **Results → records.** sure → Pair `sure`, `rule` = the rule sentence · uncertain → Pair(s) `uncertain` · paid twice → Duplicate (first = the earlier sure movement, second = this one) · pending → open item · no document → open item closed by reason `own_transfer` or `bank_fee`, `setBy` null.

## Approval: rules added in the second pass (delta 15)

- **Initials, one helper.** `personRef(person)` (`contracts/src/api/views.ts`): first letters of the first two words of the name, or the first two letters of a one-word name. domain-approval's `refOf` and every view use it.
- **A lowered threshold.** When update-rules lowers an entity's threshold, a bill whose step 1 is given and that no longer needs step 2 moves to `to_pay` in the same write (else nobody could approve it).
- **Nobody but the creator.** A team bill whose only possible approver is its creator is mode `blocked_needs_approver`: "needs another approver" + Invite. The creator is never let through.

## Connectors: rules added in the second pass

- **Platform links (delta 12).** Each mailbox and bank link names its own platform credential (`Connection.nexusCredentialId`). A live mail or bank call uses the credential of THAT link (`platformLinkOf`); with none, it refuses. It never falls back to another credential of the organisation: an unnamed platform call runs on the organisation's first credential, which may be somebody else's mailbox. server-core builds the directory from the connection rows and passes it: `buildPorts(env, { connections: directoryOf(rows) })`.
- **Bank payment (delta 5).** `BankPort.createPayment` keeps its shape; the adapter fills MyBanx's required fields: the payment order id (≤ 35 characters by its schema) as `Idempotency-Key` and `end2EndId`, `senderEmail` = `MYBANX_SENDER_EMAIL`, `redirectURL` = `TRAMP_PUBLIC_URL` + `/payments/done` (route `getPaymentReturn`: a small page, no session, no payment detail, served by api-payments), `isInstant` false, `dynamicFields` `{ trampPaymentOrderId }`. Without a sender email or a public URL every payment answers `refused` (details to copy).
- **Push (delta 4).** notify is not idempotent: write the reminder record BEFORE calling notify. Each phone's sandbox or production flag is kept in `device_registration`; `PushNotice` still carries tokens only (the adapter tries production, then sandbox).
- **Reader (delta 10).** The phone sends a photo as JPEG: `UploadedFile` refuses HEIC. Journey tests upload the fixture's exact bytes (the fake reader knows a photo by its SHA-256). The platform route runs the AI task `TRAMP_READER_TASK_ID` with body `{ input: { kind, fileName, contentType, fileBase64 } }` `[unverified until the platform keys are ready: the task's input schema must declare these four]`.
- **Expected-document sheet (delta 8).** Drawn in the entity's `sheetLanguage` (fr, nl, en; default fr). The file name stays `expected-document.pdf`.
- **Files (delta 11, 20).** Keys are built from ids: `documentFileKey(entityId, recordId, fileName)` → `<entityId>/<recordId>/<safe name>`. Disk and postgres links are tramp's own (`/files/{key}?e&n&t&s`), signed with `TRAMP_FILES_LINK_SECRET` (random per process when absent). Modes and presets: `docs/HOSTING.md`.

## Routes

Generated from `contracts/src/routes.ts`. Paths are in OpenAPI form. Auth `session` = the bearer session (one scheme, declared once); `open` = no session.

| Route | operationId | Route file | Use case | Auth | Right checked | Success |
|---|---|---|---|---|---|---|
| `GET /health` | getHealth | health.ts | — | open | — | 200 |
| `GET /openapi.json` | getOpenApi | openapi.ts | — | open | — | 200 |
| `POST /v1/auth/code` | requestCode | auth.ts | request-code | open | — | 202 |
| `POST /v1/auth/session` | openSession | auth.ts | open-session | open | — | 200 |
| `DELETE /v1/auth/session` | signOut | auth.ts | open-session | session | — | 200 |
| `GET /v1/me` | getMe | auth.ts | open-session | session | — | 200 |
| `POST /v1/organisation` | createOrganisation | organisation.ts | create-organisation | open | — | 201 |
| `PATCH /v1/organisation` | updateOrganisation | organisation.ts | update-organisation | session | update_organisation | 200 |
| `POST /v1/organisation/entities` | addEntity | organisation.ts | add-entity | session | add_entity | 201 |
| `GET /v1/todo` | getTodo | entities.ts | list-todo | session | read | 200 |
| `GET /v1/entities/{entityId}/summary` | getEntitySummary | entities.ts | summarise-entity | session | read | 200 |
| `GET /v1/group` | getGroup | entities.ts | summarise-group | session | read | 200 |
| `GET /v1/movements` | listMovements | movements.ts | list-movements | session | read | 200 |
| `GET /v1/movements/{movementId}` | getMovement | movements.ts | get-movement | session | read | 200 |
| `POST /v1/movements/{movementId}/documents` | addDocument | movements.ts | add-document | session | add_document | 201 |
| `POST /v1/movements/{movementId}/match` | matchMovement | movements.ts | confirm-pair | session | confirm_pair | 200 |
| `PUT /v1/movements/{movementId}/reason` | setReason | movements.ts | set-reason | session | set_reason | 200 |
| `POST /v1/movements/{movementId}/reason/decision` | decideReason | movements.ts | set-reason | session | decide_reason | 200 |
| `POST /v1/pairs/{pairId}/confirm` | confirmPair | movements.ts | confirm-pair | session | confirm_pair | 200 |
| `POST /v1/pairs/{pairId}/reject` | rejectPair | movements.ts | reject-pair | session | confirm_pair | 200 |
| `POST /v1/requests/drafts` | draftRequest | requests.ts | draft-request | session | send_request | 200 |
| `POST /v1/requests` | sendRequest | requests.ts | send-request | session | send_request | 201 |
| `GET /v1/duplicates` | listDuplicates | duplicates.ts | list-duplicates | session | read | 200 |
| `POST /v1/duplicates/{duplicateId}/decision` | decideDuplicate | duplicates.ts | decide-duplicate | session | decide_duplicate | 200 |
| `GET /v1/bills` | listBills | bills.ts | list-bills | session | read | 200 |
| `POST /v1/bills` | addBill | bills.ts | add-bill | session | add_bill | 201 |
| `GET /v1/bills/{billId}` | getBill | bills.ts | get-bill | session | read | 200 |
| `PATCH /v1/bills/{billId}` | correctBill | bills.ts | correct-bill | session | correct_bill | 200 |
| `POST /v1/bills/{billId}/submit` | submitBill | bills.ts | correct-bill | session | correct_bill | 200 |
| `POST /v1/bills/{billId}/approve` | approveBill | bills.ts | approve-bill | session | approve_bill | 200 |
| `POST /v1/bills/{billId}/reject` | rejectBill | bills.ts | reject-bill | session | approve_bill | 200 |
| `POST /v1/bills/{billId}/payment-order` | createPaymentOrder | payments.ts | create-payment-order | session | pay_bill | 201 |
| `GET /v1/entities/{entityId}/rules` | getRules | settings.ts | update-rules | session | read | 200 |
| `PUT /v1/entities/{entityId}/rules` | updateRules | settings.ts | update-rules | session | change_rules | 200 |
| `GET /v1/people` | listPeople | settings.ts | invite-person | session | read | 200 |
| `POST /v1/people` | invitePerson | settings.ts | invite-person | session | invite_person | 201 |
| `DELETE /v1/people/{personId}` | removePerson | settings.ts | remove-person | session | remove_person | 200 |
| `GET /v1/connections` | listConnections | settings.ts | list-connections | session | read | 200 |
| `POST /v1/connections` | startConnection | settings.ts | renew-connection | session | manage_connection | 201 |
| `POST /v1/connections/{connectionId}/renew` | renewConnection | settings.ts | renew-connection | session | manage_connection | 200 |
| `GET /v1/entities/{entityId}/exports/{month}` | exportMonth | export.ts | export-month | session | export_month | 200 |
| `PUT /v1/devices` | registerDevice | devices.ts | register-device | session | register_device | 200 |
| `GET /files/{key}` | getFile | files.ts | — | open (the link's signature and expiry) | — | 200 (the file's bytes) |
| `GET /payments/done` | getPaymentReturn | payments.ts | — | open | — | 200 (an HTML page; api-payments serves it, wave 3) |

Not in this table, on purpose: the MyBanx inbound path of the PRD (no lane owns it; the plan reads new movements by asking MyBanx on a schedule, see "## Interpretations").

### How a route file serves its routes

```ts
import type { RouteRegistrar } from "../ports/index.js";
export default function routes(r: RouteRegistrar): void {
  // ctxOf: server-core's helper that builds the UseCaseContext of the request
  r.serve("GET /v1/movements/{movementId}", async (request) => getMovement(ctxOf(request), { params: request.params, query: undefined, body: undefined }));
}
```

- `server/src/app.ts` loads every `*.ts` of `server/src/routes/`; each default-exports `(r: RouteRegistrar) => void`.
- `r.serve("METHOD /path", handler)` attaches the route's params, query, body and response schemas from the route table. Input is validated before the handler; the answer is validated on the way out.
- A key the table does not describe is still served, without schemas, and `server/tests/contract.spec.ts` goes red ("served but not described"). A described route no file serves goes red too ("described but not served").
- `request.routeOptions.config` carries `{ operationId, auth, action, file }` for server-core's hooks.
- `r.ports` and `r.env` give the connector ports and settings.

## Example data

`contracts/examples/` holds the demo record of `docs/JOURNEYS.md` as route answers: Camille's To do (6 items, €7,706.13) and after journey 1 (5 items, €5,974.73), Garage Nordique's payment, its 4-of-4 check and a one-cent-off check, Cabinet Alpha's compare, the supplier request draft, Lumiere Print paid twice, Aurore's November movements, December bills, the Delvaux bill at step 1 (Camille) and step 2 (Marc), the Elec Benelux payment preview, a lone-person bill, a blocked bill, Marc's Group, rules, people, connections, and Me for Camille, Marc and a one-person company. Screens build against these before the service exists. Every file is checked against its route's schema.

## Files over the line limit, and why (docs/CONTRACT-DELTAS.md 21)

The line-limit check (`.ts` ≤ 120 lines) targets logic modules. Split in the second pass, by responsibility: `server/src/ports/connectors.ts` (now one file per port family: `bank-port.ts`, `mail-port.ts`, `platform-link.ts`), the expected-document sheet (`sheet-text.ts`, `wrap.ts`), the S3 store (`s3-settings.ts`), the platform door (`nexus/tools.ts`), `contract.spec.ts` (now `contract*.spec.ts`, five files), the file and PDF specs (`adapter-files-presets.spec.ts`, `adapter-pdf-language.spec.ts`, readers in `server/tests/fixtures/contract/`). Still over, on purpose:

| File | Lines | Why it stays one file |
|---|---|---|
| `contracts/src/stores.ts` | 425 | the 15 store schemas, one per `docs/DATA-MAP.md` row, declarations only. A split is a root restructure every lane diffs against: the lead cuts it between waves (`stores/<group>.ts` behind this file as a barrel), never a lane mid-wave. |
| `contracts/src/organisation-model.ts`, `api/views.ts`, `primitives.ts`, `api/bills.ts` | 232, 220, 163, 122 | schema declarations of one subject each; same root rule as above. |
| `contracts/src/routes.ts` | 208 | THE route table: one row per route, the single source of the interface description. |
| `contracts/src/openapi.ts` | 167 | the description generator; one pass over the table. Split candidate: components vs paths. |
| `server/tests/adapter-files.spec.ts`, `adapter-files-presets.spec.ts`, `adapter-pdf.spec.ts` | 215, 187, 121 | lists of test cases around one battery each; the shared stand-ins already live in fixtures. |
| `server/src/app.ts`, `server/migrations/run.ts` | 131, 154 | not the contract lane's files in this pass: for their owners. |

## Changing the contract

1. The change goes to the contract lane (never edited by a consumer lane).
2. Additive by default: a new field on an existing body or record is `.optional()` or `.nullable()`; a new REQUIRED field on a shape that existing writers produce is a breaking change and lists every consumer first.
3. Bump `CONTRACT_VERSION` (`contracts/src/version.ts`), run `npm run openapi`, commit `contracts/openapi.json` with it. `server/tests/contract.spec.ts` fails while the committed file differs from the generated one.

## Interpretations made in this contract

Each is a decision the plan left open; the lead may overrule any.

1. **Three transport error codes** beside the five domain codes: `signed_out` (401, server-core's "no session"), `not_built` (501, the stubs), `internal` (500, a defect).
2. **Add document writes no pair.** `POST …/documents` only reads and checks; "Match and close" and Compare's "Accept and match" are `POST /v1/movements/{movementId}/match` (one confirmed pair, the open item closed). This keeps "a document 0.01 off creates no pair" true by construction.
3. **Files travel as base64 inside JSON** (`UploadedFile`), so every body is described by a schema; limit in `docs/CONSTANTS.md`.
4. **Sign-up is an open route** carrying the email code (`purpose: "sign_up"` on request-code).
5. **"Submit" a bill** (PRD route list) is `POST /v1/bills/{billId}/submit` in the correct-bill use case; **getting rules** is in update-rules; **listing people** in invite-person; **starting a connection** in renew-connection; **deciding a reason** in set-reason. No use-case file was added: each file keeps one verb family.
6. **Late count** = document rows in state late + bills past due. The drawn To do says "3 late" beside a Documents card "2 late of 3"; the example data says 2.
7. **To do's matched ring is the current calendar month**, the same number as the Matched ring. The drawn label "this cycle 26 Oct – 1 Dec" is not a month.
8. **Chase rhythm default is every 5 days, hand-over after 14 days** (PRD config surfaces, domain-chase acceptance). The drawn Rules screen says "remind every 3 days".
9. **The MyBanx inbound path is left out** (no owning lane; the plan polls MyBanx).
10. **Rival framework not probed.** The plan named Fastify + fastify-type-provider-zod against Hono + @hono/zod-openapi, with a one-route probe of each. Fastify was taken as planned; Hono was not probed. The interface description is generated by tramp's own `buildOpenApi` from the route table (zod 4's `toJSONSchema`), so `@fastify/swagger` is not used.
11. **Second pass, 15 Dec 2026 (each overrulable):** several uncertain candidates are one open item counted once (delta 2); a candidate group is pairs sharing `candidateGroup`; `entityCount` in Me is the WHOLE organisation's count (delta 16); a payment order id is capped at 35 characters rather than cut (delta 5); `PushNotice` keeps tokens only (delta 4, answered); the three records of 0002 sit beside the 15 stores without an id prefix.
