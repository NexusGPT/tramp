import type { Money } from "@tramp/contracts";
import type { SeedRecords } from "./kit.js";

/**
 * Contract record → table row (docs/CONTRACT.md "## Stores and columns": column = field in snake_case, a Money
 * field x = x_cents + x_currency, access = role + whole_organisation + person_entity rows, reason = reason_*).
 * entity_id of pair, request, approval and payment_order is left to the table's trigger, which copies it from
 * the parent (migrations/0001_stores.sql), so the seed cannot write a child under another entity than its parent.
 */
export interface TableRows {
  table: string;
  columns: string[];
  rows: unknown[][];
}

const cents = (m: Money | null): unknown[] => (m === null ? [null, null] : [m.cents, m.currency]);
const json = (v: unknown): string => JSON.stringify(v);

function table(name: string, columns: string, rows: unknown[][]): TableRows {
  return { table: name, columns: columns.split(",").map((c) => c.trim()), rows };
}

/** Rows in insert order: parents before children. */
export function rowsOf(r: SeedRecords): TableRows[] {
  const links = r.people.flatMap((p) =>
    p.access.role === "member" && p.access.scope.kind === "entities" ? p.access.scope.entityIds.map((e) => [p.id, e, p.organisationId]) : [],
  );
  return [
    table("organisation", "id, name, has_subsidiaries, entity_word_singular, entity_word_plural, created_at",
      r.organisations.map((o) => [o.id, o.name, o.hasSubsidiaries, o.entityWordSingular, o.entityWordPlural, o.createdAt])),
    table("entity", "id, organisation_id, name, mailbox, bank_accounts, approval_threshold_cents, approval_threshold_currency, chase_remind_every_days, chase_hand_over_after_days, created_at, sheet_language",
      r.entities.map((e) => [e.id, e.organisationId, e.name, e.mailbox, json(e.bankAccounts), ...cents(e.approvalThreshold), e.chaseRemindEveryDays, e.chaseHandOverAfterDays, e.createdAt, e.sheetLanguage])),
    table("person", "id, organisation_id, name, email, status, role, whole_organisation, job_title, created_at",
      r.people.map((p) => [p.id, p.organisationId, p.name, p.email, p.status, p.access.role, p.access.scope.kind === "organisation", p.jobTitle, p.createdAt])),
    table("person_entity", "person_id, entity_id, organisation_id", links),
    table("connection", "id, entity_id, kind, provider, state, access_ends_on, last_read_at, label, nexus_credential_id, shared_mailbox_user_id, bank_account_iban",
      r.connections.map((c) => [c.id, c.entityId, c.kind, c.provider, c.state, c.accessEndsOn, c.lastReadAt, c.label, c.nexusCredentialId, c.sharedMailboxUserId, c.bankAccountIban])),
    table("supplier", "id, organisation_id, name, email, email_domains, known_ibans",
      r.suppliers.map((s) => [s.id, s.organisationId, s.name, s.email, s.emailDomains, s.knownIbans])),
    table("movement", "id, entity_id, bank_account_iban, date, time, direction, amount_cents, amount_currency, counterparty, counterparty_iban, reference, bank_id, structured_reference, free_text, bank_transaction_code, execution_date",
      r.movements.map((m) => [m.id, m.entityId, m.bankAccountIban, m.date, m.time, m.direction, ...cents(m.amount), m.counterparty, m.counterpartyIban, m.reference, m.bankId,
        m.structuredReference ?? null, m.freeText ?? null, m.bankTransactionCode ?? null, m.executionDate ?? null])),
    table("document", "id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at",
      r.documents.map((d) => [d.id, d.entityId, d.fileKey, d.fileName, d.contentType, d.source, d.read === null ? null : json(d.read), d.createdBy, d.createdAt])),
    table("pair", "id, movement_id, document_id, rule, state, confirmed_by, confirmed_at, created_at, candidate_group",
      r.pairs.map((p) => [p.id, p.movementId, p.documentId, p.rule, p.state, p.confirmedBy, p.confirmedAt, p.createdAt, p.candidateGroup])),
    table("open_item", "id, entity_id, movement_id, state, opened_on, asked_date, reminders_sent, last_reminded_on, handed_over_on, reason_code, reason_note, reason_set_by, reason_set_at, reason_decision, reason_decided_by, reason_decided_at, closed_at, closed_by",
      r.openItems.map((o) => [o.id, o.entityId, o.movementId, o.state, o.openedOn, o.askedDate, o.remindersSent, o.lastRemindedOn, o.handedOverOn,
        o.reason?.code ?? null, o.reason?.note ?? null, o.reason?.setBy ?? null, o.reason?.setAt ?? null, o.reason?.decision ?? null, o.reason?.decidedBy ?? null, o.reason?.decidedAt ?? null,
        o.closedAt, o.closedBy])),
    table("request", "id, open_item_id, supplier_email, from_mailbox, subject, body, attachment_file_key, sent_by, sent_at",
      r.requests.map((q) => [q.id, q.openItemId, q.supplierEmail, q.fromMailbox, q.subject, q.body, q.attachmentFileKey, q.sentBy, q.sentAt])),
    table("duplicate", "id, entity_id, first_movement_id, second_movement_id, shared_fields, verdict, refund_to_ask, decided_by, decided_at",
      r.duplicates.map((d) => [d.id, d.entityId, d.firstMovementId, d.secondMovementId, d.sharedFields, d.verdict, d.refundToAsk, d.decidedBy, d.decidedAt])),
    table("bill", "id, entity_id, supplier_id, number, total_cents, total_currency, vat_cents, vat_currency, issued_on, due_on, iban, reference, file_key, source, stage, created_by, created_at",
      r.bills.map((b) => [b.id, b.entityId, b.supplierId, b.number, ...cents(b.total), ...cents(b.vat), b.issuedOn, b.dueOn, b.iban, b.reference, b.fileKey, b.source, b.stage, b.createdBy, b.createdAt])),
    table("approval", "id, bill_id, person_id, step, verdict, reason, warnings_shown, at, reset",
      r.approvals.map((a) => [a.id, a.billId, a.personId, a.step, a.verdict, a.reason, a.warningsShown, a.at, a.reset])),
    table("payment_order", "id, bill_id, from_iban, to_iban, reference, amount_cents, amount_currency, state, bank_link, movement_id, created_by, created_at",
      r.paymentOrders.map((p) => [p.id, p.billId, p.fromIban, p.toIban, p.reference, ...cents(p.amount), p.state, p.bankLink, p.movementId, p.createdBy, p.createdAt])),
  ];
}
