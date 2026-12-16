/**
 * The Drizzle tables of tramp's database: the 15 stores of docs/DATA-MAP.md, the person-entity link,
 * Better Auth's sign-in tables, and the service records + file table of migration 0002. The DDL source is server/migrations/*.sql (it also holds the CHECK
 * constraints and triggers, which this file does not repeat); this file is the typed mirror the code
 * queries with. `npx tsx migrations/checks/verify.ts` proves, on a migrated database, that the two agree
 * (columns, types, nullability, defaults, keys, foreign keys, indexes) and that each store table equals its
 * contract record (contracts/src/stores.ts) plus ADDED_COLUMNS.
 * Never run `drizzle-kit push` or `generate` against a database: the SQL files are the migrations.
 * Migration 0004 extends the version 1 tables for version 2: its columns come from schema-v2/v1-ext.columns.ts
 * (generated from schema-v2/v1-ext.ts, which also writes the SQL), spread LAST in each table below.
 *
 * Conventions (docs/CONTRACT.md): table = store name; column = field name in snake_case; Money x =
 * x_cents (bigint, read as a JS number) + x_currency ('EUR'); a calendar date is read as 'YYYY-MM-DD';
 * an instant is timestamptz; enum values are the schema's literal strings.
 */
import type { BankAccount, ReadValues } from "@tramp/contracts";
import { CURRENCY_LIST } from "@tramp/contracts/currency-units";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import {
  approvalExt, billExt, connectionExt, deviceRegistrationExt, documentExt, duplicateExt, entityExt, eventLogExt, movementExt, organisationExt,
  paymentOrderExt, personExt, requestExt, supplierExt, tapTokenExt,
} from "./schema-v2/v1-ext.columns.js";
import { extNames, V2_ENUM } from "./schema-v2/v1-ext.js";

const cents = (name: string) => bigint(name, { mode: "number" });
const currency = (name: string) => text(name, { enum: ["EUR"] });
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });
const DOCUMENT_SOURCE = V2_ENUM["document.source"];
/** Postgres bytea as a Node Buffer (Drizzle has no built-in bytea column). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// ---------- 1. organisation ----------
export const organisation = pgTable("organisation", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  hasSubsidiaries: boolean("has_subsidiaries").notNull(),
  entityWordSingular: text("entity_word_singular").notNull().default("Company"),
  entityWordPlural: text("entity_word_plural").notNull().default("Companies"),
  createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...organisationExt,
});

// ---------- 2. entity ----------
export const entity = pgTable(
  "entity",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull().references(() => organisation.id),
    name: text("name").notNull(),
    mailbox: text("mailbox"),
    bankAccounts: jsonb("bank_accounts").$type<BankAccount[]>().notNull().default([]),
    approvalThresholdCents: cents("approval_threshold_cents").notNull().default(50000),
    approvalThresholdCurrency: currency("approval_threshold_currency").notNull().default("EUR"),
    chaseRemindEveryDays: integer("chase_remind_every_days").notNull().default(5),
    chaseHandOverAfterDays: integer("chase_hand_over_after_days").notNull().default(14),
    createdAt: instant("created_at").notNull(),
    // 0002 (added last: ALTER TABLE appends, and verify.ts compares the column order)
    sheetLanguage: text("sheet_language", { enum: ["fr", "nl", "en"] }).notNull().default("fr"),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...entityExt,
  },
  (t) => [unique("entity_id_organisation_id_key").on(t.id, t.organisationId), index("entity_organisation_idx").on(t.organisationId)],
);

// ---------- 3. person + person_entity ----------
/** access = role + whole_organisation + person_entity rows (a finance lead or an accountant: always whole). */
export const person = pgTable(
  "person",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull().references(() => organisation.id),
    name: text("name").notNull(),
    email: text("email").notNull(),
    status: text("status", { enum: V2_ENUM["person.status"] }).notNull(),
    role: text("role", { enum: ["member", "finance_lead", "accountant"] }).notNull(),
    wholeOrganisation: boolean("whole_organisation").notNull(),
    jobTitle: text("job_title"),
    createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...personExt,
  },
  (t) => [
    unique("person_id_organisation_id_key").on(t.id, t.organisationId),
    uniqueIndex("person_organisation_email_key").on(t.organisationId, sql`lower(${t.email})`),
    // 0004: a chat id belongs to one person of the organisation
    uniqueIndex("person_organisation_slack_user_id_key").on(t.organisationId, t.slackUserId).where(sql`slack_user_id IS NOT NULL`),
    uniqueIndex("person_organisation_slack_email_key").on(t.organisationId, t.slackEmail).where(sql`slack_email IS NOT NULL`),
    uniqueIndex("person_organisation_teams_user_id_key").on(t.organisationId, t.teamsUserId).where(sql`teams_user_id IS NOT NULL`),
    uniqueIndex("person_organisation_teams_conversation_id_key").on(t.organisationId, t.teamsConversationId).where(sql`teams_conversation_id IS NOT NULL`),
    uniqueIndex("person_organisation_google_chat_user_id_key").on(t.organisationId, t.googleChatUserId).where(sql`google_chat_user_id IS NOT NULL`),
  ],
);

/** A member's named entities. organisation_id makes both foreign keys prove one organisation. */
export const personEntity = pgTable(
  "person_entity",
  {
    personId: text("person_id").notNull(),
    entityId: text("entity_id").notNull(),
    organisationId: text("organisation_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "person_entity_pkey", columns: [t.personId, t.entityId] }),
    foreignKey({ name: "person_entity_person_id_organisation_id_fkey", columns: [t.personId, t.organisationId], foreignColumns: [person.id, person.organisationId] }).onDelete("cascade"),
    foreignKey({ name: "person_entity_entity_id_organisation_id_fkey", columns: [t.entityId, t.organisationId], foreignColumns: [entity.id, entity.organisationId] }),
    index("person_entity_entity_idx").on(t.entityId),
  ],
);

// ---------- 4. connection ----------
export const connection = pgTable(
  "connection",
  {
    id: text("id").primaryKey(),
    /** null for an organisation-level kind (0004): slack, teams, google_chat, ai_provider, accounting, scim, hr */
    entityId: text("entity_id").references(() => entity.id),
    kind: text("kind", { enum: V2_ENUM["connection.kind"] }).notNull(),
    provider: text("provider", { enum: V2_ENUM["connection.provider"] }).notNull(),
    state: text("state", { enum: V2_ENUM["connection.state"] }).notNull(),
    accessEndsOn: day("access_ends_on"),
    lastReadAt: instant("last_read_at"),
    label: text("label").notNull(),
    // 0002: the platform credential of THIS link, never a fallback (server/src/ports/connections.ts)
    nexusCredentialId: text("nexus_credential_id"),
    sharedMailboxUserId: text("shared_mailbox_user_id"),
    bankAccountIban: text("bank_account_iban"),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...connectionExt,
  },
  (t) => [index("connection_entity_idx").on(t.entityId)],
);

// ---------- 5. movement ----------
export const movement = pgTable(
  "movement",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    bankAccountIban: text("bank_account_iban").notNull(),
    date: day("date").notNull(),
    time: text("time"),
    direction: text("direction", { enum: ["out", "in"] }).notNull(),
    amountCents: cents("amount_cents").notNull(),
    amountCurrency: text("amount_currency", { enum: CURRENCY_LIST }).notNull().default("EUR"),
    counterparty: text("counterparty").notNull(),
    counterpartyIban: text("counterparty_iban"),
    reference: text("reference"),
    bankId: text("bank_id").notNull(),
    // 0002: the parts the matching rules read apart (null = the bank gave none, or a row before 0002)
    structuredReference: text("structured_reference"),
    freeText: text("free_text"),
    bankTransactionCode: text("bank_transaction_code"),
    executionDate: day("execution_date"),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...movementExt,
  },
  (t) => [
    unique("movement_bank_account_iban_bank_id_key").on(t.bankAccountIban, t.bankId),
    unique("movement_id_entity_id_key").on(t.id, t.entityId),
    index("movement_entity_date_idx").on(t.entityId, t.date),
    index("movement_cash_category_idx").on(t.cashCategoryId),
  ],
);

// ---------- 6. document ----------
export const document = pgTable(
  "document",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    source: text("source", { enum: DOCUMENT_SOURCE }).notNull(),
    read: jsonb("read").$type<ReadValues>(),
    createdBy: text("created_by").references(() => person.id),
    createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...documentExt,
  },
  (t) => [
    unique("document_id_entity_id_key").on(t.id, t.entityId),
    index("document_entity_idx").on(t.entityId),
    index("document_entity_sha256_idx").on(t.entityId, t.sha256),
    index("document_bill_idx").on(t.billId),
  ],
);

// ---------- 7. pair ----------
/** entityId may be left out on insert: the database fills it from the movement. */
export const pair = pgTable(
  "pair",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    movementId: text("movement_id").notNull(),
    documentId: text("document_id").notNull(),
    rule: text("rule").notNull(),
    state: text("state", { enum: ["sure", "uncertain", "confirmed", "rejected"] }).notNull(),
    confirmedBy: text("confirmed_by").references(() => person.id),
    confirmedAt: instant("confirmed_at"),
    createdAt: instant("created_at").notNull(),
    // 0002: pairs sharing a group are ONE candidate (two or three documents for one movement)
    candidateGroup: text("candidate_group"),
  },
  (t) => [
    unique("pair_movement_document_key").on(t.movementId, t.documentId),
    index("pair_candidate_group_idx").on(t.candidateGroup).where(sql`candidate_group IS NOT NULL`),
    foreignKey({ name: "pair_movement_id_entity_id_fkey", columns: [t.movementId, t.entityId], foreignColumns: [movement.id, movement.entityId] }),
    foreignKey({ name: "pair_document_id_entity_id_fkey", columns: [t.documentId, t.entityId], foreignColumns: [document.id, document.entityId] }),
    index("pair_entity_idx").on(t.entityId),
    index("pair_movement_idx").on(t.movementId, t.state),
    index("pair_document_idx").on(t.documentId),
  ],
);

// ---------- 8. open_item ----------
export const openItem = pgTable(
  "open_item",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    movementId: text("movement_id").notNull(),
    state: text("state", { enum: ["waiting", "late", "handed_over", "reason_pending", "closed"] }).notNull(),
    openedOn: day("opened_on").notNull(),
    askedDate: day("asked_date"),
    remindersSent: integer("reminders_sent").notNull().default(0),
    lastRemindedOn: day("last_reminded_on"),
    handedOverOn: day("handed_over_on"),
    reasonCode: text("reason_code", { enum: V2_ENUM["open_item.reason_code"] }),
    reasonNote: text("reason_note"),
    reasonSetBy: text("reason_set_by").references(() => person.id),
    reasonSetAt: instant("reason_set_at"),
    reasonDecision: text("reason_decision", { enum: ["approved", "rejected"] }),
    reasonDecidedBy: text("reason_decided_by").references(() => person.id),
    reasonDecidedAt: instant("reason_decided_at"),
    closedAt: instant("closed_at"),
    closedBy: text("closed_by", { enum: ["match", "reason"] }),
  },
  (t) => [
    foreignKey({ name: "open_item_movement_id_entity_id_fkey", columns: [t.movementId, t.entityId], foreignColumns: [movement.id, movement.entityId] }),
    unique("open_item_movement_id_key").on(t.movementId),
    unique("open_item_id_entity_id_key").on(t.id, t.entityId),
    index("open_item_entity_state_idx").on(t.entityId, t.state),
  ],
);

// ---------- 9. request ----------
/** entityId may be left out on insert: the database fills it from the open item. */
export const request = pgTable(
  "request",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    // 0004 relaxed these NOT NULLs: an outside message (notifications.md 5.13) may have no open item and be a draft
    openItemId: text("open_item_id"),
    supplierEmail: text("supplier_email"),
    fromMailbox: text("from_mailbox"),
    subject: text("subject"),
    body: text("body"),
    attachmentFileKey: text("attachment_file_key"),
    sentBy: text("sent_by").references(() => person.id),
    sentAt: instant("sent_at"),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...requestExt,
  },
  (t) => [
    foreignKey({ name: "request_open_item_id_entity_id_fkey", columns: [t.openItemId, t.entityId], foreignColumns: [openItem.id, openItem.entityId] }),
    index("request_entity_idx").on(t.entityId),
    index("request_open_item_idx").on(t.openItemId),
  ],
);

// ---------- 10. duplicate ----------
export const duplicate = pgTable(
  "duplicate",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    firstMovementId: text("first_movement_id").notNull(),
    secondMovementId: text("second_movement_id").notNull(),
    sharedFields: text("shared_fields").array().notNull().$type<("supplier" | "amount" | "reference" | "iban")[]>(),
    verdict: text("verdict", { enum: ["double_payment", "two_purchases"] }),
    refundToAsk: boolean("refund_to_ask").notNull().default(false),
    decidedBy: text("decided_by").references(() => person.id),
    decidedAt: instant("decided_at"),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...duplicateExt,
  },
  (t) => [
    foreignKey({ name: "duplicate_first_movement_id_entity_id_fkey", columns: [t.firstMovementId, t.entityId], foreignColumns: [movement.id, movement.entityId] }),
    // 0004: the second movement may sit in another entity (multi-entity.md 5.6)
    foreignKey({ name: "duplicate_second_movement_id_fkey", columns: [t.secondMovementId], foreignColumns: [movement.id] }),
    foreignKey({ name: "duplicate_second_movement_id_second_entity_id_fkey", columns: [t.secondMovementId, t.secondEntityId], foreignColumns: [movement.id, movement.entityId] }),
    index("duplicate_entity_idx").on(t.entityId),
    index("duplicate_first_movement_idx").on(t.firstMovementId),
    index("duplicate_second_movement_idx").on(t.secondMovementId),
  ],
);

// ---------- 11. supplier (belongs to the organisation, not one entity) ----------
export const supplier = pgTable(
  "supplier",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull().references(() => organisation.id),
    name: text("name").notNull(),
    email: text("email"),
    emailDomains: text("email_domains").array().notNull().default(sql`'{}'`),
    knownIbans: text("known_ibans").array().notNull().default(sql`'{}'`),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...supplierExt,
  },
  (t) => [index("supplier_organisation_idx").on(t.organisationId)],
);

// ---------- 12. bill ----------
export const bill = pgTable(
  "bill",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    supplierId: text("supplier_id").notNull().references(() => supplier.id),
    // 0004 relaxed number, total_cents, due_on, iban: a draft bill may lack them (svc-bills-intake CS-B1)
    number: text("number"),
    totalCents: cents("total_cents"),
    totalCurrency: text("total_currency", { enum: V2_ENUM["bill.total_currency"] }).notNull().default("EUR"),
    vatCents: cents("vat_cents"),
    vatCurrency: text("vat_currency", { enum: V2_ENUM["bill.vat_currency"] }),
    issuedOn: day("issued_on"),
    dueOn: day("due_on"),
    iban: text("iban"),
    reference: text("reference"),
    fileKey: text("file_key").notNull(),
    source: text("source", { enum: V2_ENUM["bill.source"] }).notNull(),
    stage: text("stage", { enum: V2_ENUM["bill.stage"] }).notNull(),
    createdBy: text("created_by").references(() => person.id),
    createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...billExt,
  },
  (t) => [
    unique("bill_id_entity_id_key").on(t.id, t.entityId),
    index("bill_entity_stage_idx").on(t.entityId, t.stage),
    index("bill_supplier_idx").on(t.supplierId),
  ],
);

// ---------- 13. approval ----------
/** entityId may be left out on insert: the database fills it from the bill. */
export const approval = pgTable(
  "approval",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    /** 0004: null when the subject is not a bill */
    billId: text("bill_id"),
    /** 0004: null only for a timeout or an AI clearance */
    personId: text("person_id").references(() => person.id),
    step: smallint("step").notNull().$type<1 | 2>(),
    verdict: text("verdict", { enum: V2_ENUM["approval.verdict"] }).notNull(),
    reason: text("reason"),
    warningsShown: text("warnings_shown").array().notNull().default(sql`'{}'`).$type<("new_bank_account" | "repeated_bill")[]>(),
    at: instant("at").notNull(),
    reset: boolean("reset").notNull().default(false),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...approvalExt,
  },
  (t) => [
    foreignKey({ name: "approval_bill_id_entity_id_fkey", columns: [t.billId, t.entityId], foreignColumns: [bill.id, bill.entityId] }),
    index("approval_entity_idx").on(t.entityId),
    index("approval_bill_idx").on(t.billId),
  ],
);

// ---------- 14. payment_order ----------
/** entityId may be left out on insert when billId is set: the database fills it from the bill. 0004: one design for
 * bills, pay-backs and cash (docs/CORE-SEAMS-V2.md, wave 2b ruling); payment_order_bill holds the bills one order pays. */
export const paymentOrder = pgTable(
  "payment_order",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id").notNull().references(() => entity.id),
    billId: text("bill_id"),
    fromIban: text("from_iban").notNull(),
    toIban: text("to_iban").notNull(),
    reference: text("reference").notNull(),
    amountCents: cents("amount_cents").notNull(),
    amountCurrency: text("amount_currency", { enum: V2_ENUM["payment_order.amount_currency"] }).notNull().default("EUR"),
    state: text("state", { enum: V2_ENUM["payment_order.state"] }).notNull(),
    bankLink: text("bank_link"),
    movementId: text("movement_id"),
    /** 0004: null when a job built the order */
    createdBy: text("created_by").references(() => person.id),
    createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...paymentOrderExt,
  },
  (t) => [
    foreignKey({ name: "payment_order_bill_id_entity_id_fkey", columns: [t.billId, t.entityId], foreignColumns: [bill.id, bill.entityId] }),
    foreignKey({ name: "payment_order_movement_id_entity_id_fkey", columns: [t.movementId, t.entityId], foreignColumns: [movement.id, movement.entityId] }),
    foreignKey({ name: "payment_order_replaces_id_fkey", columns: [t.replacesId], foreignColumns: [t.id] }),
    // 0004: one LIVE order for a WHOLE bill (part orders, part_index set, may be several); live = docs/CORE-SEAMS-V2.md "Live payment orders"
    uniqueIndex("payment_order_bill_id_key").on(t.billId).where(sql`part_index IS NULL AND state IN ('draft', 'prepared', 'handed_to_bank_app', 'seen_on_bank')`),
    uniqueIndex("payment_order_cash_transfer_live_key").on(t.subjectType, t.subjectId).where(sql`subject_type = 'cash_transfer' AND state IN ('draft', 'prepared', 'handed_to_bank_app', 'seen_on_bank')`),
    uniqueIndex("payment_order_batch_payee_key").on(t.batchId, t.payeePersonId).where(sql`batch_id IS NOT NULL`),
    index("payment_order_entity_idx").on(t.entityId),
    index("payment_order_movement_idx").on(t.movementId),
    index("payment_order_subject_idx").on(t.subjectType, t.subjectId),
  ],
);

/** 0004: the bills one payment order pays, and how much of each (wave 2b ruling). */
export const paymentOrderBill = pgTable(
  "payment_order_bill",
  {
    paymentOrderId: text("payment_order_id").notNull().references(() => paymentOrder.id, { onDelete: "cascade" }),
    billId: text("bill_id").notNull().references(() => bill.id),
    amountCents: cents("amount_cents").notNull(),
    amountCurrency: text("amount_currency", { enum: CURRENCY_LIST }).notNull(),
  },
  (t) => [primaryKey({ name: "payment_order_bill_pkey", columns: [t.paymentOrderId, t.billId] }), index("payment_order_bill_bill_idx").on(t.billId)],
);

// ---------- 15. event_log (append-only: the database refuses UPDATE and DELETE) ----------
export const eventLog = pgTable(
  "event_log",
  {
    id: text("id").primaryKey(),
    organisationId: text("organisation_id").notNull().references(() => organisation.id),
    personId: text("person_id").references(() => person.id),
    action: text("action").notNull(),
    recordId: text("record_id").notNull(),
    at: instant("at").notNull(),
    detail: jsonb("detail").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...eventLogExt,
  },
  (t) => [
    index("event_log_organisation_at_idx").on(t.organisationId, t.at),
    index("event_log_record_idx").on(t.recordId),
    foreignKey({ name: "event_log_entity_id_fkey", columns: [t.entityId], foreignColumns: [entity.id] }),
    index("event_log_entity_idx").on(t.entityId),
    index("event_log_subject_idx").on(t.subjectType, t.subjectId),
  ],
);

// ---------- sign-in: Better Auth 1.7.30 default tables and column names ----------
// Pass them to Better Auth's Drizzle adapter: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }).
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique("user_email_key"),
  emailVerified: boolean("emailVerified").notNull(),
  image: text("image"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique("session_token_key"),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_userId_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    providerId: text("providerId").notNull(),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: timestamp("accessTokenExpiresAt", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  },
  (t) => [index("account_userId_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ---------- 0002: the service records (contracts/src/service-records.ts) and the files of TRAMP_FILES_MODE=postgres ----------
/** One row per person and phone (PUT /v1/devices); a push token belongs to ONE person. */
export const deviceRegistration = pgTable(
  "device_registration",
  {
    personId: text("person_id").notNull().references(() => person.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    pushToken: text("push_token").notNull(),
    platform: text("platform", { enum: V2_ENUM["device_registration.platform"] }).notNull(),
    environment: text("environment", { enum: ["sandbox", "production"] }).notNull(),
    registeredAt: instant("registered_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...deviceRegistrationExt,
  },
  (t) => [primaryKey({ name: "device_registration_pkey", columns: [t.personId, t.deviceId] }), unique("device_registration_push_token_key").on(t.pushToken)],
);

/** The one-use code of a supplier-request draft (C17): only its SHA-256 is stored. */
export const tapToken = pgTable(
  "tap_token",
  {
    tokenSha256: text("token_sha256").primaryKey(),
    personId: text("person_id").notNull().references(() => person.id, { onDelete: "cascade" }),
    /** 0004: null when the token's subject is not a movement (subject_type, subject_id) */
    movementId: text("movement_id").references(() => movement.id),
    expiresAt: instant("expires_at").notNull(),
    usedAt: instant("used_at"),
    createdAt: instant("created_at").notNull(),
    // 0004 (appended: ALTER TABLE adds at the end; v1-ext.ts is the source)
    ...tapTokenExt,
  },
  (t) => [index("tap_token_person_idx").on(t.personId)],
);

/** Wrong sign-in codes per lower-case address (C13, C14). */
export const signInLockout = pgTable("sign_in_lockout", {
  email: text("email").primaryKey(),
  wrongCodes: integer("wrong_codes").notNull().default(0),
  lastWrongAt: instant("last_wrong_at"),
  lockedUntil: instant("locked_until"),
});

/** The files of TRAMP_FILES_MODE=postgres (server/src/adapters/files/postgres.ts); no contract record. */
export const storedFile = pgTable("stored_file", {
  key: text("key").primaryKey(),
  contentType: text("content_type").notNull(),
  bytes: bytea("bytes").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  storedAt: instant("stored_at").notNull(),
});

// ---------- groupings the checks and other lanes read ----------
/** The 15 store tables, keyed by store name (contracts/src/primitives.ts STORE_NAMES). */
export const STORE_TABLES = {
  organisation,
  entity,
  person,
  connection,
  movement,
  document,
  pair,
  open_item: openItem,
  request,
  duplicate,
  supplier,
  bill,
  approval,
  payment_order: paymentOrder,
  event_log: eventLog,
} as const;
export type StoreTable = keyof typeof STORE_TABLES;

/**
 * Columns a store table carries beyond its contract record.
 * entity_id: "every table holding entity data has an entity_id column with a foreign key" (lane acceptance).
 */
export const ADDED_COLUMNS: Partial<Record<StoreTable, readonly string[]>> = {
  pair: ["entity_id"],
  request: ["entity_id", ...extNames("request")],
  approval: ["entity_id", ...extNames("approval")],
  // payment_order: its 0004 columns are fields of the contract record (contracts/src/stores.ts PaymentOrder)
  payment_order: ["entity_id"],
  // 0004 (version 2 columns a version 2 area reads and writes; the version 1 records keep their shapes)
  organisation: extNames("organisation"),
  entity: extNames("entity"),
  person: extNames("person"),
  connection: extNames("connection"),
  movement: extNames("movement"),
  document: extNames("document"),
  duplicate: extNames("duplicate"),
  supplier: extNames("supplier"),
  bill: extNames("bill"),
  event_log: extNames("event_log"),
};

export const LINK_TABLES = { person_entity: personEntity, payment_order_bill: paymentOrderBill } as const;
export const SIGN_IN_TABLES = { user, session, account, verification } as const;
/** The three service records of 0002, keyed like contracts/src/service-records.ts SERVICE_RECORDS. */
export const SERVICE_TABLES = { device_registration: deviceRegistration, tap_token: tapToken, sign_in_lockout: signInLockout } as const;
export type ServiceTable = keyof typeof SERVICE_TABLES;
/** Tables without a contract record. */
export const FILE_TABLES = { stored_file: storedFile } as const;
/** Every table of the database except the runner's own record (schema_migration). */
export const ALL_TABLES = { ...STORE_TABLES, ...LINK_TABLES, ...SIGN_IN_TABLES, ...SERVICE_TABLES, ...FILE_TABLES } as const;

/** Unique keys other lanes rely on, by constraint name (a violation answers SQLSTATE 23505). */
export const UNIQUE_KEYS = {
  /** One live order for a WHOLE bill (0004: part orders may be several): a second concurrent Pay fails here → `conflict`. */
  paymentOrderPerBill: "payment_order_bill_id_key",
  /** The same bank movement read twice. */
  movementPerBankId: "movement_bank_account_iban_bank_id_key",
  /** One open item per movement. */
  openItemPerMovement: "open_item_movement_id_key",
  /** One person per email inside an organisation (case-insensitive). */
  personEmailPerOrganisation: "person_organisation_email_key",
  /** One pair per (movement, document): a rejected pair is kept and never proposed again. */
  pairPerMovementDocument: "pair_movement_document_key",
  /** A push token belongs to one person. */
  devicePushToken: "device_registration_push_token_key",
} as const;
