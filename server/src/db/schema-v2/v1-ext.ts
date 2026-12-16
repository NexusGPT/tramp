/**
 * Migration 0004: the version 1 tables as the version 2 area files extend them (docs/CORE-SEAMS-V2.md).
 * ONE source for three outputs: the SQL of 0004 and its reversal (v1-ext-sql.ts), and the Drizzle columns
 * schema.ts appends to each version 1 table (extColumns). Every change is additive: a new column is nullable or
 * has a default, a NOT NULL is relaxed, an enum check is widened. No foreign key is added to a new column here:
 * the phase plan is add (0004) → backfill (the area parts) → enforce (a later migration), docs/lanes/schema-seams-v2.md;
 * the only keys added now are the ones an area asked for (V1_FK).
 * Generated outputs: `npx tsx src/db/schema-v2/v1-ext-gen.ts` (from server/) writes migrations/0004_v1_extensions(.down).sql,
 * migrations/checks/0004_v1_extensions.check.sql and src/db/schema-v2/v1-ext.columns.ts.
 * The version 1 contract records keep their shapes: the new columns are ADDED_COLUMNS (schema.ts), so no version 1
 * request or answer changes; a version 2 area reads and writes them through its own SQL.
 */
import { CURRENCY_LIST } from "@tramp/contracts/currency-units";

export type ExtType = "text" | "bool" | "int" | "bigint" | "date" | "instant" | "jsonb" | "text[]";
/** [column, type, { nn: NOT NULL, def: SQL default literal, check: SQL condition, values: the allowed values (a CHECK IN, and the Drizzle enum) }, source line] */
export type ExtCol = readonly [string, ExtType, { nn?: true; def?: string; check?: string; values?: readonly string[] }, string];

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");
const inList = (col: string, values: readonly string[]) => `${col} IN (${list(values)})`;
export const CURRENCIES = CURRENCY_LIST;
const cur = (col: string) => inList(col, CURRENCIES);

/** The columns 0004 adds, per version 1 table, in the order they are added (the order verify.ts compares). */
export const V1_EXT = {
  organisation: [
    ["channels_off", "text[]", { nn: true, def: "'{}'", check: `channels_off <@ ARRAY[${list(["email", "slack", "teams", "push"])}]` }, "notifications.md 5.4"],
    ["notice_sender_address", "text", {}, "notifications.md 5.4"],
    ["cash_balance_kind", "text", { nn: true, def: "'current'", values: ["current", "available"] }, "cash-forecast.md 5.9"],
    ["reporting_currency", "text", { nn: true, def: "'EUR'", values: CURRENCIES }, "multi-entity.md 5.3"],
    ["primary_entity_id", "text", { check: "primary_entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "multi-entity.md 5.3"],
    ["sheet_web_lookups", "bool", { nn: true, def: "false" }, "sheets.md 5.8"],
    ["sheet_ai_send", "text", { nn: true, def: "'cells'", values: ["cells", "headers_and_formulas"] }, "sheets.md 5.8"],
    ["sheet_default_keep", "text", {}, "sheets.md 5.8"],
    ["sheet_idle_minutes", "int", { check: "sheet_idle_minutes >= 1" }, "sheets.md 5.8"],
    ["sheet_search_key_ciphertext", "text", {}, "sheets.md 5.8 (stored secret, never returned)"],
    ["sheet_search_key_last4", "text", {}, "sheets.md 5.8"],
    ["allow_personal_mailbox", "bool", { nn: true, def: "true" }, "extension.md 233"],
    ["extension_fetch_receipts", "bool", { nn: true, def: "false" }, "extension.md 233"],
    ["extension_site_record", "bool", { nn: true, def: "false" }, "extension.md 233"],
    ["allowed_redirect_uris", "text[]", { nn: true, def: "'{}'" }, "developer-platform.md 5.12"],
    ["travel_setting", "jsonb", { nn: true, def: `'{"travel_on": true}'`, check: "jsonb_typeof(travel_setting) = 'object'" }, "travel.md 239 (one per organisation, a part of organisation)"],
  ],
  entity: [
    ["legal_name", "text", { check: "char_length(legal_name) BETWEEN 1 AND 160" }, "multi-entity.md 5.2"],
    ["trade_name", "text", { check: "char_length(trade_name) <= 120" }, "multi-entity.md 5.2"],
    ["description", "text", { check: "char_length(description) <= 500" }, "multi-entity.md 5.2"],
    ["country", "text", { nn: true, def: "'BE'", check: "country ~ '^[A-Z]{2}$'" }, "multi-entity.md 5.2"],
    ["enterprise_number", "text", {}, "multi-entity.md 5.2"],
    ["vat_number", "text", {}, "multi-entity.md 5.2"],
    ["address", "jsonb", {}, "multi-entity.md 5.2"],
    ["year_founded", "int", { check: "year_founded BETWEEN 1800 AND 2200" }, "multi-entity.md 5.2"],
    ["website", "text", {}, "multi-entity.md 5.2"],
    ["parent_entity_id", "text", { check: "parent_entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "multi-entity.md 5.2"],
    ["ownership", "text", { values: ["parent", "subsidiary", "sister", "branch"] }, "multi-entity.md 5.2"],
    ["is_primary", "bool", { nn: true, def: "false" }, "multi-entity.md 5.2"],
    ["home_currency", "text", { nn: true, def: "'EUR'", values: CURRENCIES }, "multi-entity.md 5.2"],
    ["allowed_currencies", "text[]", { nn: true, def: "'{EUR}'", check: `allowed_currencies <@ ARRAY[${list(CURRENCIES)}]` }, "multi-entity.md 5.2"],
    ["paying_accounts", "jsonb", {}, "multi-entity.md 5.2"],
    ["close_date", "date", {}, "month-end-close.md 5.2"],
    ["close_business_day", "int", { nn: true, def: "5", check: "close_business_day BETWEEN 1 AND 20" }, "month-end-close.md 5.2"],
    ["close_auto", "bool", { nn: true, def: "false" }, "month-end-close.md 5.2"],
    ["close_holidays", "jsonb", {}, "month-end-close.md 5.2 (a list of dates; jsonb, the default list lives in the area)"],
    ["accrued_liability_account", "text", {}, "month-end-close.md 5.2"],
    ["accrual_reversal_rule", "text", { nn: true, def: "'next_month_first_day'" }, "month-end-close.md 5.2"],
    ["accrual_line_format", "text", { nn: true, def: "'per_account'", values: ["per_item", "per_account"] }, "month-end-close.md 5.2"],
    ["amortization_suggest", "bool", { nn: true, def: "false" }, "month-end-close.md 5.2"],
    ["amortization_min_cents", "bigint", { nn: true, def: "50000", check: "amortization_min_cents >= 0" }, "month-end-close.md 5.2"],
    ["amortization_min_currency", "text", { nn: true, def: "'EUR'", values: CURRENCIES }, "month-end-close.md 5.2"],
  ],
  person: [
    ["base_role_id", "text", { check: "base_role_id ~ '^rol_[0-9a-z]{6,40}$'" }, "security-roles.md person"],
    ["reports_to", "text", { check: "reports_to ~ '^per_[0-9a-z]{6,40}$'" }, "security-roles.md person"],
    ["department_id", "text", { check: "department_id ~ '^dep_[0-9a-z]{6,40}$'" }, "security-roles.md person"],
    ["location_id", "text", { check: "location_id ~ '^loc_[0-9a-z]{6,40}$'" }, "security-roles.md person"],
    ["home_entity_id", "text", { check: "home_entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "security-roles.md person"],
    ["ends_on", "date", {}, "security-roles.md person"],
    ["external_firm", "text", {}, "security-roles.md person"],
    ["managed_by", "text", { nn: true, def: "'hand'", values: ["hand", "scim", "hr"] }, "security-roles.md person"],
    ["managed_fields", "text[]", { nn: true, def: "'{}'" }, "security-roles.md person"],
    ["fields", "jsonb", { nn: true, def: "'{}'", check: "jsonb_typeof(fields) = 'object'" }, "security-roles.md person"],
    ["invite_expires_at", "instant", {}, "security-roles.md person"],
    ["owner", "bool", { nn: true, def: "false" }, "security-roles.md person"],
    ["second_step_reset_at", "instant", {}, "security-roles.md person; svc-security-sign-in SEC-16"],
    ["locale", "text", {}, "security-roles.md person"],
    ["invite_scheduled_on", "date", {}, "svc-security-roles: the send date of a scheduled invite"],
    ["slack_user_id", "text", {}, "notifications.md 5.7"],
    ["slack_email", "text", {}, "notifications.md 5.7"],
    ["teams_user_id", "text", {}, "notifications.md 5.7"],
    ["teams_conversation_id", "text", {}, "notifications.md 5.7"],
    ["google_chat_user_id", "text", {}, "notifications.md 5.7"],
  ],
  connection: [
    ["organisation_id", "text", { check: "organisation_id ~ '^org_[0-9a-z]{6,40}$'" }, "security-roles.md connection (organisation-level kinds have no entity)"],
    ["reach", "text", { values: ["person", "entity", "company"] }, "security-roles.md connection; extension.md mail_reading"],
    ["person_id", "text", { check: "person_id ~ '^per_[0-9a-z]{6,40}$'" }, "security-roles.md connection (reach person)"],
    ["secret_ciphertext", "text", {}, "security-roles.md connection (stored secret, never returned)"],
    ["secret_last4", "text", {}, "security-roles.md connection"],
    ["secret_set_at", "instant", {}, "security-roles.md connection"],
    ["disconnected_by", "text", {}, "security-roles.md connection"],
    ["disconnected_at", "instant", {}, "security-roles.md connection"],
    ["workspace_id", "text", {}, "notifications.md 5.5"],
    ["workspace_name", "text", {}, "notifications.md 5.5"],
    ["teams_app_installed", "bool", {}, "notifications.md 5.5"],
    ["bot_user_id", "text", {}, "notifications.md 5.5"],
    ["connected_by", "text", {}, "notifications.md 5.5"],
    ["remote_company_id", "text", {}, "accounting-sync.md 271"],
    ["base_url", "text", {}, "accounting-sync.md 271"],
    ["is_active", "bool", { nn: true, def: "true" }, "accounting-sync.md 271"],
    ["ready_to_migrate", "bool", { nn: true, def: "false" }, "accounting-sync.md 271"],
    ["software_version", "text", {}, "accounting-sync.md 271"],
    ["last_refreshed_at", "instant", {}, "accounting-sync.md 271"],
    ["config", "jsonb", {}, "ai-cost.md 5.1 (kept on disconnect)"],
    ["write_allowed", "bool", { nn: true, def: "false" }, "ai-cost.md 5.1"],
    ["credit_pool", "jsonb", {}, "ai-cost.md 5.1"],
    ["first_read_days", "int", { check: "first_read_days BETWEEN 1 AND 365" }, "ai-cost.md 5.1 (required for kind ai_provider)"],
    ["last_import_at", "instant", {}, "ai-cost.md 5.1"],
  ],
  movement: [
    ["cash_category_id", "text", { check: "cash_category_id ~ '^ccat_[0-9a-z]{6,40}$'" }, "cash-forecast.md 5.7"],
    ["cash_category_set_by", "text", { check: "cash_category_set_by ~ '^per_[0-9a-z]{6,40}$'" }, "cash-forecast.md 5.7"],
    ["original_amount_cents", "bigint", { check: "original_amount_cents >= 0" }, "multi-entity.md 5.6"],
    ["original_amount_currency", "text", { values: CURRENCIES }, "multi-entity.md 5.6"],
  ],
  document: [
    ["bill_id", "text", { check: "bill_id ~ '^bill_[0-9a-z]{6,40}$'" }, "bill-pay.md 401"],
    ["role", "text", { values: ["invoice", "email", "supporting", "credit_memo", "xml_einvoice", "remittance"] }, "bill-pay.md 401"],
    ["sha256", "text", { check: "sha256 ~ '^[0-9a-f]{64}$'" }, "bill-pay.md 401; svc-intake CS-1"],
    ["pages", "int", { check: "pages >= 1" }, "bill-pay.md 401"],
    ["invoice_id", "text", {}, "receivables.md 315"],
    ["billing_schedule_id", "text", {}, "receivables.md 315"],
    ["pay_back_id", "text", {}, "reimbursements.md 331"],
    ["channel_sender", "text", {}, "expenses.md (the sender of a channel capture)"],
    ["mail_from", "text", {}, "extension.md 235"],
    ["mail_subject", "text", {}, "extension.md 235"],
    ["mail_received_at", "instant", {}, "extension.md 235"],
    ["approval_task_id", "text", { check: "approval_task_id ~ '^atsk_[0-9a-z]{6,40}$'" }, "svc-approvals seam 7: a document uploaded to an outside step (uploadOutsideDocument)"],
  ],
  open_item: [],
  request: [
    ["kind", "text", { nn: true, def: "'supplier_document'" }, "notifications.md 5.13 (outside_message: version 1's request, extended)"],
    ["subject_type", "text", { nn: true, def: "'movement'" }, "notifications.md 5.13"],
    ["subject_id", "text", {}, "notifications.md 5.13 (backfilled from the open item's movement)"],
    ["channel", "text", { nn: true, def: "'email'" }, "notifications.md 5.13"],
    ["to_address", "text", {}, "notifications.md 5.13"],
    ["cc_addresses", "text[]", { nn: true, def: "'{}'" }, "notifications.md 5.13"],
    ["from_connection_id", "text", {}, "notifications.md 5.13"],
    ["subject_line", "text", {}, "notifications.md 5.13"],
    ["text", "text", {}, "notifications.md 5.13"],
    ["file_keys", "text[]", { nn: true, def: "'{}'" }, "notifications.md 5.13"],
    ["asks", "jsonb", {}, "notifications.md 5.13"],
    ["link_token_sha256", "text", {}, "notifications.md 5.13"],
    ["expires_at", "instant", {}, "notifications.md 5.13"],
    ["send_at", "instant", {}, "notifications.md 5.13"],
    ["state", "text", { nn: true, def: "'sent'", values: ["draft", "scheduled", "sent", "failed", "cancelled"] }, "notifications.md 5.13"],
    ["drafted_by", "text", {}, "notifications.md 5.13"],
    ["ai_reasons", "jsonb", {}, "notifications.md 5.13"],
    ["provider_message_id", "text", {}, "notifications.md 5.13"],
  ],
  duplicate: [["second_entity_id", "text", { check: "second_entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "multi-entity.md 5.6"]],
  supplier: [
    ["legal_name", "text", {}, "vendors.md 299"],
    ["vat_number", "text", {}, "vendors.md 299"],
    ["enterprise_number", "text", {}, "vendors.md 299"],
    ["country", "text", { nn: true, def: "'BE'", check: "country ~ '^[A-Z]{2}$'" }, "vendors.md 299"],
    ["address", "jsonb", {}, "vendors.md 299"],
    ["status", "text", { nn: true, def: "'active'", values: ["active", "inactive", "on_hold", "pending", "unmanaged"] }, "vendors.md 299"],
    ["category_id", "text", { check: "category_id ~ '^scat_[0-9a-z]{6,40}$'" }, "vendors.md 299"],
    ["department_id", "text", { check: "department_id ~ '^dep_[0-9a-z]{6,40}$'" }, "vendors.md 299"],
    ["parent_supplier_id", "text", { check: "parent_supplier_id ~ '^sup_[0-9a-z]{6,40}$'" }, "vendors.md 299"],
    ["payment_terms_days", "int", { check: "payment_terms_days BETWEEN 0 AND 365" }, "vendors.md 299"],
    ["default_payment_method", "text", { values: ["sepa_transfer", "direct_debit", "company_card", "outside_tramp"] }, "vendors.md 299"],
    ["default_entity_id", "text", { check: "default_entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "vendors.md 299"],
    ["merged_into_id", "text", { check: "merged_into_id ~ '^sup_[0-9a-z]{6,40}$'" }, "vendors.md 299"],
    ["tax_check", "text", { nn: true, def: "'not_checked'", values: ["not_checked", "valid", "invalid", "unavailable"] }, "vendors.md 299"],
    ["tax_checked_at", "instant", {}, "vendors.md 299"],
    ["created_source", "text", { values: ["person", "bill", "import", "accounting", "form", "interface"] }, "vendors.md 299"],
    ["held_by", "text", {}, "vendors.md 299"],
    ["held_at", "instant", {}, "vendors.md 299"],
    ["hold_reason", "text", {}, "svc-suppliers (the lead's relay, 16 Dec)"],
    ["kind", "text", { nn: true, def: "'company'", values: ["company", "person"] }, "CORE-SEAMS-V2 wave 2b (svc-suppliers)"],
    ["tax_beneficiary", "bool", { nn: true, def: "false" }, "vendors.md 299 (bill-pay 281.50)"],
    ["national_number", "text", {}, "vendors.md 299 (a person beneficiary only)"],
    ["default_coding", "jsonb", {}, "vendors.md 299"],
    ["lines_collapsed", "bool", { nn: true, def: "false" }, "vendors.md 299"],
    ["group_payments", "bool", { nn: true, def: "true" }, "vendors.md 299"],
    ["portal_state", "text", { nn: true, def: "'none'", values: ["none", "invited", "active"] }, "vendors.md 299"],
  ],
  bill: [
    ["description", "text", {}, "bill-pay.md 399"],
    ["order_number", "text", {}, "bill-pay.md 399"],
    ["supplier_contact_id", "text", {}, "bill-pay.md 399"],
    ["supplier_bank_account_id", "text", {}, "bill-pay.md 399"],
    ["payment_method", "text", { nn: true, def: "'sepa'", values: ["sepa", "sepa_instant", "non_sepa", "direct_debit", "company_card", "outside_tramp"] }, "bill-pay.md 399"],
    ["payment_date", "date", {}, "bill-pay.md 399"],
    ["estimated_arrival", "date", {}, "bill-pay.md 399"],
    ["held", "bool", { nn: true, def: "false" }, "bill-pay.md 399"],
    ["hold_reason", "text", {}, "bill-pay.md 399"],
    ["held_by", "text", {}, "bill-pay.md 399"],
    ["held_at", "instant", {}, "bill-pay.md 399"],
    ["origin", "text", { values: ["mailbox", "forward", "upload", "photo", "spreadsheet", "portal", "accounting", "recurring", "copy", "interface"] }, "bill-pay.md 399"],
    ["intake_mail_id", "text", { check: "intake_mail_id ~ '^iml_[0-9a-z]{6,40}$'" }, "bill-pay.md 399"],
    ["series_id", "text", {}, "bill-pay.md 399"],
    ["series_index", "int", { check: "series_index >= 1" }, "bill-pay.md 399"],
    ["lines_collapsed", "bool", { nn: true, def: "false" }, "bill-pay.md 399"],
    ["paid_elsewhere_at", "instant", {}, "bill-pay.md 399"],
    ["paid_elsewhere_how", "text", {}, "bill-pay.md 399"],
    ["override_reasons", "jsonb", { nn: true, def: "'[]'", check: "jsonb_typeof(override_reasons) = 'array'" }, "bill-pay.md 399"],
    ["auto_submitted", "bool", { nn: true, def: "false" }, "bill-pay.md 399"],
    ["withholding_check", "text", { values: ["not_needed", "clear", "with_debts", "not_checked"] }, "bill-pay.md 399"],
    ["withheld_cents", "bigint", { check: "withheld_cents >= 0" }, "bill-pay.md 399"],
    ["withheld_currency", "text", { values: CURRENCIES }, "bill-pay.md 399"],
    ["service_from", "date", {}, "month-end-close.md 5.3"],
    ["service_to", "date", {}, "month-end-close.md 5.3"],
    ["supplier_identity_id", "text", { check: "supplier_identity_id ~ '^sid_[0-9a-z]{6,40}$'" }, "multi-entity.md 5.6"],
    ["mail_from", "text", {}, "extension.md 236"],
    ["mail_subject", "text", {}, "extension.md 236"],
    ["mail_received_at", "instant", {}, "extension.md 236"],
  ],
  approval: [
    ["subject_type", "text", { nn: true, def: "'bill'" }, "approvals.md 307"],
    ["subject_id", "text", {}, "approvals.md 307 (backfilled from bill_id)"],
    ["flow_id", "text", {}, "approvals.md 307"],
    ["task_id", "text", {}, "approvals.md 307"],
    ["source", "text", { nn: true, def: "'person'", values: ["person", "ai", "timeout", "interface"] }, "approvals.md 307"],
    ["on_behalf_of", "text", { check: "on_behalf_of ~ '^per_[0-9a-z]{6,40}$'" }, "approvals.md 307"],
    ["round", "int", { nn: true, def: "1", check: "round >= 1" }, "svc-approvals seam 4 (the flow's round, approvals.md 305)"],
  ],
  payment_order: [
    ["subject_type", "text", { nn: true, def: "'bill'", values: ["bill", "pay_back_batch", "refund", "cash_transfer"] }, "CORE-SEAMS-V2 wave 2b ruling"],
    ["subject_id", "text", {}, "CORE-SEAMS-V2 wave 2b ruling (backfilled from bill_id)"],
    ["batch_id", "text", {}, "reimbursements.md 329"],
    ["part_index", "int", { check: "part_index BETWEEN 1 AND 20" }, "CORE-SEAMS-V2 wave 2b ruling (HR-BILL-02)"],
    ["requested_date", "date", {}, "CORE-SEAMS-V2 wave 2b ruling (BILL-53)"],
    ["instant", "bool", { nn: true, def: "false" }, "CORE-SEAMS-V2 wave 2b ruling (BILL-61)"],
    ["free_text", "text", {}, "reimbursements.md 329"],
    ["release_state", "text", { nn: true, def: "'not_needed'", values: ["not_needed", "waiting", "released"] }, "CORE-SEAMS-V2 wave 2b ruling"],
    ["failure_code", "text", {}, "CORE-SEAMS-V2 wave 2b ruling"],
    ["failure_text", "text", {}, "CORE-SEAMS-V2 wave 2b ruling"],
    ["replaces_id", "text", { check: "replaces_id ~ '^po_[0-9a-z]{6,40}$'" }, "CORE-SEAMS-V2 wave 2b ruling (its key to payment_order is in schema.ts)"],
    ["tell_supplier", "bool", { nn: true, def: "false" }, "CORE-SEAMS-V2 wave 2b ruling"],
    ["payee_person_id", "text", { check: "payee_person_id ~ '^per_[0-9a-z]{6,40}$'" }, "reimbursements.md 329"],
  ],
  event_log: [
    ["actor_type", "text", { nn: true, def: "'person'", values: ["person", "tramp", "ai", "scim", "hr", "developer_key"] }, "security-roles.md event_log"],
    ["actor_id", "text", {}, "security-roles.md event_log"],
    ["token_id", "text", { check: "token_id ~ '^dtk_[0-9a-z]{6,40}$'" }, "security-roles.md event_log; developer-platform.md"],
    ["acts_for_id", "text", {}, "security-roles.md event_log"],
    ["kind", "text", {}, "security-roles.md event_log (SEC-26)"],
    ["subject_type", "text", {}, "security-roles.md event_log"],
    ["subject_id", "text", {}, "security-roles.md event_log"],
    ["entity_id", "text", { check: "entity_id ~ '^ent_[0-9a-z]{6,40}$'" }, "security-roles.md event_log"],
    ["affected_person_id", "text", {}, "security-roles.md event_log"],
    ["own_item", "bool", { nn: true, def: "false" }, "security-roles.md event_log"],
    ["before", "jsonb", {}, "security-roles.md event_log (secrets masked)"],
    ["after", "jsonb", {}, "security-roles.md event_log (secrets masked)"],
    ["ip", "text", {}, "security-roles.md event_log"],
    ["method", "text", {}, "security-roles.md event_log; mobile-app.md 5.3"],
  ],
  tap_token: [
    ["subject_type", "text", { nn: true, def: "'movement'" }, "notifications.md 5.12"],
    ["subject_id", "text", {}, "notifications.md 5.12 (backfilled from movement_id)"],
    ["outside_message_id", "text", { check: "outside_message_id ~ '^req_[0-9a-z]{6,40}$'" }, "notifications.md 5.12"],
  ],
  device_registration: [["app_version", "text", { nn: true, def: "'1.0.0'", check: "char_length(app_version) BETWEEN 1 AND 40" }, "mobile-app.md 5.2"]],
} as const satisfies Record<string, readonly ExtCol[]>;
export type V1ExtTable = keyof typeof V1_EXT;

/** NOT NULL relaxed (additive: every existing row stays valid). */
export const V1_RELAX: readonly { table: string; column: string; why: string }[] = [
  { table: "connection", column: "entity_id", why: "organisation-level kinds (slack, teams, google_chat, ai_provider, accounting, scim, hr) have no entity" },
  { table: "approval", column: "bill_id", why: "approvals.md 307: bill_id now filled only for bills" },
  { table: "approval", column: "person_id", why: "approvals.md 307: null only for timeout and AI" },
  { table: "payment_order", column: "bill_id", why: "reimbursements.md 329 and the wave 2b ruling: a pay-back batch, refund or cash transfer has no bill" },
  { table: "payment_order", column: "created_by", why: "wave 2b ruling: jobs build orders" },
  { table: "tap_token", column: "movement_id", why: "notifications.md 5.12: a tap token's subject is any subject" },
  { table: "request", column: "open_item_id", why: "notifications.md 5.13: an outside message's subject may be other than an open item" },
  { table: "request", column: "supplier_email", why: "notifications.md 5.13: to_address holds the recipient" },
  { table: "request", column: "from_mailbox", why: "notifications.md 5.13: from_connection_id holds the sender" },
  { table: "request", column: "subject", why: "notifications.md 5.13: a draft may have no subject yet" },
  { table: "request", column: "body", why: "notifications.md 5.13: a draft may have no text yet" },
  { table: "request", column: "attachment_file_key", why: "notifications.md 5.13: file_keys holds the attachments" },
  { table: "request", column: "sent_by", why: "notifications.md 5.13: a draft is not sent" },
  { table: "request", column: "sent_at", why: "notifications.md 5.13: a draft is not sent" },
  { table: "bill", column: "number", why: "svc-bills-intake CS-B1: a draft bill may lack its number" },
  { table: "bill", column: "total_cents", why: "svc-bills-intake CS-B1: a draft bill may lack its total" },
  { table: "bill", column: "due_on", why: "svc-bills-intake CS-B1: a draft bill may lack its due date" },
  { table: "bill", column: "iban", why: "svc-bills-intake CS-B1: a draft bill may lack its bank account" },
];

/** The version 2 value lists of the version 1 enum columns 0004 widens (schema.ts types its enums with them). */
const DOC_SOURCES = ["photo", "mailbox", "upload", "email_forward", "slack", "teams", "extension", "camera_roll", "declaration", "structured_file", "receipt_fetch", "desktop", "portal"] as const;
export const V2_ENUM = {
  "person.status": ["draft", "invited", "invite_expired", "active", "on_hold", "inactive", "removed"],
  "connection.kind": ["bank", "mailbox", "calendar", "scim", "hr", "slack", "teams", "google_chat", "ai_provider", "accounting", "payments"],
  "connection.provider": ["belfius", "bnp_paribas_fortis", "kbc", "ing", "gmail", "outlook", "google_calendar", "outlook_calendar", "scim", "hr",
    "slack", "microsoft_teams", "google_chat", "anthropic", "claude_enterprise", "openai", "chatgpt_enterprise", "cursor", "google_cloud",
    "aws_bedrock", "azure_openai", "fireworks", "stripe", "odoo", "exact_online", "xero", "quickbooks_online",
    "file", "interface", "sftp"],
  "connection.state": ["connected", "ends_soon", "expired", "not_connected", "not_available", "linked", "failed_to_auth", "revoked", "disconnected", "refused"],
  "document.source": DOC_SOURCES,
  "bill.source": DOC_SOURCES,
  "bill.stage": ["to_check", "to_approve", "to_pay", "paid", "rejected", "archived"],
  "bill.total_currency": CURRENCIES,
  "bill.vat_currency": CURRENCIES,
  "approval.verdict": ["approved", "rejected", "changes_requested", "approved_as_exception", "approved_by_timeout", "cleared_by_ai"],
  "payment_order.state": ["draft", "prepared", "handed_to_bank_app", "seen_on_bank", "refused_by_bank", "failed", "cancelled"],
  "payment_order.amount_currency": CURRENCIES,
  "movement.amount_currency": CURRENCIES,
  "open_item.reason_code": ["no_document_exists", "lost", "bank_fee", "own_transfer", "other", "cancelled"],
  "device_registration.platform": ["ios", "macos"],
} as const satisfies Record<string, readonly string[]>;
const V1_ENUM: Record<keyof typeof V2_ENUM, readonly string[]> = {
  "person.status": ["invited", "active", "removed"],
  "connection.kind": ["bank", "mailbox"],
  "connection.provider": ["belfius", "bnp_paribas_fortis", "kbc", "ing", "gmail", "outlook"],
  "connection.state": ["connected", "ends_soon", "expired", "not_connected", "not_available"],
  "document.source": ["photo", "mailbox", "upload"],
  "bill.source": ["photo", "mailbox", "upload"],
  "bill.stage": ["to_check", "to_approve", "to_pay", "paid", "rejected"],
  "bill.total_currency": ["EUR"],
  "bill.vat_currency": ["EUR"],
  "approval.verdict": ["approved", "rejected"],
  "payment_order.state": ["handed_to_bank_app", "seen_on_bank", "refused_by_bank"],
  "payment_order.amount_currency": ["EUR"],
  "movement.amount_currency": ["EUR"],
  "open_item.reason_code": ["no_document_exists", "lost", "bank_fee", "own_transfer", "other"],
  "device_registration.platform": ["ios"],
};
const WHY_ENUM: Record<keyof typeof V2_ENUM, string> = {
  "person.status": "security-roles.md person",
  "connection.kind": "security-roles.md connection; notifications.md 5.5; ai-cost.md; accounting-sync.md 271; svc-invoices seam 7 (payments)",
  "connection.provider": "the providers of the new kinds (the AI providers as ai-cost.md 5.1 lists them)",
  "connection.state": "accounting-sync.md 271; ai-cost.md 5.1 (refused)",
  "document.source": "CORE-SEAMS-V2 wave 2b (expenses, bills intake)",
  "bill.source": "bill-pay.md 399 (the intake sources)",
  "bill.stage": "bill-pay.md 399",
  "bill.total_currency": "bill-pay.md 399; multi-entity.md 5.6",
  "bill.vat_currency": "multi-entity.md 5.6",
  "approval.verdict": "approvals.md 307",
  "payment_order.state": "CORE-SEAMS-V2 wave 2b ruling",
  "payment_order.amount_currency": "multi-entity.md 5.6",
  "movement.amount_currency": "multi-entity.md 5.6 (svc-entities: a bank account in another currency)",
  "open_item.reason_code": "expenses.md 358 and 587 (the expense is cancelled)",
  "device_registration.platform": "mobile-app.md 5.2",
};
const oneValue = (col: string, v: readonly string[]) => (v.length === 1 ? `${col} = '${v[0]}'` : inList(col, v));

/** Check constraints replaced: version 1 condition → version 2 condition. A new constraint has before "". */
export const V1_WIDEN: readonly { table: string; constraint: string; before: string; after: string; why: string }[] = [
  ...(Object.keys(V2_ENUM) as (keyof typeof V2_ENUM)[]).map((k) => {
    const [table, column] = k.split(".") as [string, string];
    return { table, constraint: `${table}_${column}_check`, before: oneValue(column, V1_ENUM[k]), after: inList(column, V2_ENUM[k]), why: WHY_ENUM[k] };
  }),
  { table: "connection", constraint: "connection_entity_or_organisation_check", before: "",
    after: "entity_id IS NOT NULL OR organisation_id IS NOT NULL", why: "a connection belongs to an entity or to the organisation" },
  { table: "approval", constraint: "approval_check", before: "verdict = 'approved' OR reason IS NOT NULL",
    after: "verdict IN ('approved', 'approved_by_timeout', 'cleared_by_ai') OR reason IS NOT NULL", why: "approvals.md 307: a reason is required for reject, changes and exception" },
  { table: "movement", constraint: "movement_original_amount_check", before: "",
    after: "(original_amount_cents IS NULL) = (original_amount_currency IS NULL)", why: "a nullable Money has its parts null together (map.ts convention)" },
  { table: "bill", constraint: "bill_withheld_check", before: "", after: "(withheld_cents IS NULL) = (withheld_currency IS NULL)", why: "a nullable Money has its parts null together" },
];

/** Unique keys added or replaced. A partial unique key is a unique index (verify.ts compares indexes by name). */
export const V1_UNIQUE: readonly { table: string; name: string; columns: readonly string[]; where: string; replaces?: true; why: string }[] = [
  ...(["slack_user_id", "slack_email", "teams_user_id", "teams_conversation_id", "google_chat_user_id"] as const).map((c) => ({
    table: "person", name: `person_organisation_${c}_key`, columns: ["organisation_id", c], where: `${c} IS NOT NULL`,
    why: "notifications.md 5.7: a chat id belongs to one person of the organisation" })),
  { table: "payment_order", name: "payment_order_bill_id_key", columns: ["bill_id"], replaces: true,
    where: "part_index IS NULL AND state IN ('draft', 'prepared', 'handed_to_bank_app', 'seen_on_bank')",
    why: "docs/CORE-SEAMS-V2.md 'Live payment orders': one LIVE order for a WHOLE bill (part orders, part_index set, may be several; a refused, failed or cancelled order leaves room for its retry, BILL-67), the database's guard against a double Pay, under the version 1 name (UNIQUE_KEYS.paymentOrderPerBill)" },
  { table: "payment_order", name: "payment_order_cash_transfer_live_key", columns: ["subject_type", "subject_id"],
    where: "subject_type = 'cash_transfer' AND state IN ('draft', 'prepared', 'handed_to_bank_app', 'seen_on_bank')", why: "wave 2b ruling: one live order per cash transfer (live as 'Live payment orders' defines it)" },
  { table: "payment_order", name: "payment_order_batch_payee_key", columns: ["batch_id", "payee_person_id"], where: "batch_id IS NOT NULL", why: "wave 2b ruling" },
];

/** Foreign keys 0004 adds (asked by an area; every other new reference waits for the enforce phase). */
export const V1_FK: readonly { table: string; name: string; columns: readonly string[]; refTable: string; refColumns: readonly string[]; why: string }[] = [
  { table: "event_log", name: "event_log_entity_id_fkey", columns: ["entity_id"], refTable: "entity", refColumns: ["id"], why: "core-seams-v2 (the event-log writer)" },
  { table: "payment_order", name: "payment_order_replaces_id_fkey", columns: ["replaces_id"], refTable: "payment_order", refColumns: ["id"], why: "wave 2b ruling" },
  { table: "duplicate", name: "duplicate_second_movement_id_fkey", columns: ["second_movement_id"], refTable: "movement", refColumns: ["id"],
    why: "multi-entity.md 5.6: the second movement may sit in another entity" },
  { table: "duplicate", name: "duplicate_second_movement_id_second_entity_id_fkey", columns: ["second_movement_id", "second_entity_id"], refTable: "movement",
    refColumns: ["id", "entity_id"], why: "multi-entity.md 5.6: second_entity_id, when set, is the second movement's entity" },
];
/** Foreign keys 0004 drops; the reversal adds each back with its version 1 definition. */
export const V1_FK_DROP: readonly { table: string; name: string; definition: string; why: string }[] = [
  { table: "duplicate", name: "duplicate_second_movement_id_entity_id_fkey", definition: "FOREIGN KEY (second_movement_id, entity_id) REFERENCES movement (id, entity_id)",
    why: "multi-entity.md 5.6 (svc-entities): a duplicate pair may span two entities; the two keys above replace it" },
];

/** Plain indexes 0004 adds. */
export const V1_INDEX: readonly { table: string; name: string; columns: readonly string[]; why: string }[] = [
  { table: "event_log", name: "event_log_entity_idx", columns: ["entity_id"], why: "core-seams-v2; the activity list per entity" },
  { table: "event_log", name: "event_log_subject_idx", columns: ["subject_type", "subject_id"], why: "security-roles.md: the history of one subject" },
  { table: "document", name: "document_entity_sha256_idx", columns: ["entity_id", "sha256"], why: "add-document's same-file check (svc-intake CS-1)" },
  { table: "document", name: "document_bill_idx", columns: ["bill_id"], why: "bill-pay.md 401: the documents of a bill" },
  { table: "payment_order", name: "payment_order_subject_idx", columns: ["subject_type", "subject_id"], why: "wave 2b ruling: the live orders of a subject, summed in the transaction" },
  { table: "movement", name: "movement_cash_category_idx", columns: ["cash_category_id"], why: "cash-forecast.md 5.7: movements per category" },
];

/** Backfills of 0004 (each one UPDATE on rows written before it; the check proves none is left). */
export const V1_BACKFILL: readonly { table: string; sql: string; left: string; why: string }[] = [
  { table: "payment_order", sql: "UPDATE payment_order SET subject_id = bill_id WHERE subject_id IS NULL AND bill_id IS NOT NULL",
    left: "SELECT count(*) FROM payment_order WHERE subject_id IS NULL AND bill_id IS NOT NULL", why: "a version 1 order's subject is its bill" },
  { table: "approval", sql: "UPDATE approval SET subject_id = bill_id WHERE subject_id IS NULL AND bill_id IS NOT NULL",
    left: "SELECT count(*) FROM approval WHERE subject_id IS NULL AND bill_id IS NOT NULL", why: "a version 1 approval's subject is its bill" },
  { table: "tap_token", sql: "UPDATE tap_token SET subject_id = movement_id WHERE subject_id IS NULL AND movement_id IS NOT NULL",
    left: "SELECT count(*) FROM tap_token WHERE subject_id IS NULL AND movement_id IS NOT NULL", why: "a version 1 token's subject is its movement" },
  { table: "request", sql: "UPDATE request r SET subject_id = oi.movement_id FROM open_item oi WHERE r.subject_id IS NULL AND oi.id = r.open_item_id",
    left: "SELECT count(*) FROM request WHERE subject_id IS NULL AND open_item_id IS NOT NULL", why: "a version 1 request asks about an open item's movement" },
  { table: "connection", sql: "UPDATE connection c SET organisation_id = e.organisation_id FROM entity e WHERE c.organisation_id IS NULL AND e.id = c.entity_id",
    left: "SELECT count(*) FROM connection WHERE organisation_id IS NULL", why: "every connection names its organisation" },
];

/** The link table 0004 creates (wave 2b ruling): the bills one payment order pays, and how much of each. */
export const PAYMENT_ORDER_BILL_SQL = `CREATE TABLE payment_order_bill (
  payment_order_id text NOT NULL REFERENCES payment_order (id) ON DELETE CASCADE,
  bill_id          text NOT NULL REFERENCES bill (id),
  amount_cents     bigint NOT NULL CHECK (amount_cents >= 0),
  amount_currency  text NOT NULL CHECK (${cur("amount_currency")}),
  CONSTRAINT payment_order_bill_pkey PRIMARY KEY (payment_order_id, bill_id)
);
CREATE INDEX payment_order_bill_bill_idx ON payment_order_bill (bill_id);`;

/** The column names 0004 adds to a version 1 table (schema.ts ADDED_COLUMNS, for the store tables). */
export const extNames = (table: V1ExtTable): string[] => (V1_EXT[table] as readonly ExtCol[]).map((c) => c[0]);

const SQL_TYPE: Record<ExtType, string> = {
  text: "text", bool: "boolean", int: "integer", bigint: "bigint", date: "date", instant: "timestamptz", jsonb: "jsonb", "text[]": "text[]",
};
export const sqlTypeOf = (t: ExtType) => SQL_TYPE[t];
