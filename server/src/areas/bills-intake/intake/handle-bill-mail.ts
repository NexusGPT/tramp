import { newId } from "../../../core/ids.js";
import { ApiFailure } from "../../../ports/index.js";
import { INVOICE_LIKE } from "../constants.js";
import { chooseEntity } from "../domain/entity-choice.js";
import { authenticationFailed, bareAddress, senderAllowed } from "../domain/sender.js";
import type { SenderFilter } from "../domain/sender.js";
import type { Sql } from "../store.js";
import { finishDraft, sha256Of, startDraft } from "./draft.js";
import { readBillFile, readNothing } from "./read-file.js";
import type { BillMailHandling, BillMailInput, BillMailOutcome } from "./types.js";

/**
 * The handler of purpose `bills` (BILL-01, 03, 05, 25): one email to a bills intake address. The sender filter first
 * (a forged or unknown sender makes no draft), then per file: a file already in the organisation (same SHA-256) is a
 * duplicate; any other is read (layer 2, else layer 3) and becomes one draft at `to_check` in the chosen entity.
 * A store this needs that is not built yet leaves the email for the next run (null), never half-handled.
 */
export async function handleBillMail(input: BillMailInput): Promise<BillMailHandling | null> {
  try {
    return await handle(input);
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "not_built") {
      input.log("warn", "bills-intake.not_built", { message: error.message, messageId: input.mail.messageId });
      return null;
    }
    throw error;
  }
}

const line = (outcome: BillMailOutcome, reason: string | null, rest: Partial<BillMailHandling> = {}): BillMailHandling => ({ outcome, reason, billIds: [], madeIds: [], skippedFiles: null, replyState: "none", ...rest });

async function handle({ sql, ports, now, mail, address, intakeMailId }: BillMailInput): Promise<BillMailHandling> {
  const org = address.organisationId;
  if (authenticationFailed(mail.authenticationResults)) return line("refused_not_authenticated", "the mailbox could not authenticate the sender");
  const setting = (await sql<{ sender_filter: SenderFilter; attachment_filter: string }>(`SELECT sender_filter, attachment_filter FROM intake_setting WHERE organisation_id = $1`, [org]))[0] ?? { sender_filter: "known", attachment_filter: "invoice_like" };
  const senders = await sql<{ emails: string[]; domains: string[]; people: string[] }>(
    `SELECT coalesce((SELECT array_agg(email) FROM supplier WHERE organisation_id = $1 AND email IS NOT NULL), '{}') AS emails,
            coalesce((SELECT array_agg(d) FROM supplier, unnest(email_domains) d WHERE organisation_id = $1), '{}') AS domains,
            coalesce((SELECT array_agg(email) FROM person WHERE organisation_id = $1), '{}') AS people`,
    [org],
  );
  const known = senders[0] ?? { emails: [], domains: [], people: [] };
  if (!senderAllowed(setting.sender_filter, mail.from, { supplierEmails: known.emails, supplierDomains: known.domains, personEmails: known.people })) {
    return line("filtered", `${bareAddress(mail.from)} is not a known sender`);
  }
  const wanted = (contentType: string) => setting.attachment_filter === "all" || (INVOICE_LIKE as readonly string[]).includes(contentType.toLowerCase());
  const skipped = mail.attachments.filter((a) => !wanted(a.contentType)).map((a) => ({ name: a.fileName, why: "not an invoice file" }));
  const files = mail.attachments.filter((a) => wanted(a.contentType));
  if (files.length === 0) return line("no_attachment", "no invoice file attached", { skippedFiles: skipped.length > 0 ? skipped : null });
  const senderSupplierId = await supplierOfSender(sql, org, mail.from);
  const billIds: string[] = [];
  const madeIds: string[] = [];
  for (const file of files) {
    const same = (await sql<{ bill_id: string | null }>(`SELECT d.bill_id FROM document d JOIN entity e ON e.id = d.entity_id WHERE e.organisation_id = $1 AND d.sha256 = $2 LIMIT 1`, [org, sha256Of(file.bytes)]))[0];
    if (same !== undefined) {
      skipped.push({ name: file.fileName, why: `duplicate file (SHA-256) of ${same.bill_id ?? "a stored document"}` });
      continue;
    }
    const reading = await readBillFile(sql, ports, org, file);
    if (readNothing(reading)) {
      skipped.push({ name: file.fileName, why: "unreadable: nothing could be read on this file" });
      continue;
    }
    const supplierId = senderSupplierId ?? (await supplierFor(sql, org, reading.supplierName, mail.from));
    const twin = reading.number === null ? undefined : (await sql<{ id: string }>(`SELECT b.id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE e.organisation_id = $1 AND b.supplier_id = $2 AND lower(btrim(b.number)) = lower(btrim($3)) ORDER BY b.created_at LIMIT 1`, [org, supplierId, reading.number]))[0];
    if (twin !== undefined) {
      skipped.push({ name: file.fileName, why: `duplicate bill: same supplier and number as ${twin.id}` });
      continue;
    }
    const entityId = await entityFor(sql, org, address.entityId, supplierId, address.createdBy);
    const fromMail = { intakeMailId, from: bareAddress(mail.from), subject: mail.subject, receivedAt: mail.receivedAt };
    const draft = await startDraft(sql, ports, { organisationId: org, entityId, supplierId, file, origin: "mailbox", createdBy: null, now, mail: fromMail });
    await finishDraft(sql, ports, draft, reading);
    billIds.push(draft.billId);
    madeIds.push(draft.documentId);
  }
  const skippedFiles = skipped.length > 0 ? skipped : null;
  if (billIds.length > 0) return line("drafts", null, { billIds, madeIds, skippedFiles });
  const allDuplicates = skipped.filter((s) => s.why.startsWith("duplicate")).length === files.length;
  return allDuplicates ? line("duplicate", skipped.map((s) => s.why).join("; "), { skippedFiles }) : line("unreadable", "no file could be read", { skippedFiles });
}

async function supplierOfSender(sql: Sql, org: string, from: string): Promise<string | null> {
  const address = bareAddress(from);
  const domain = address.slice(address.lastIndexOf("@") + 1);
  const rows = await sql<{ id: string }>(`SELECT id FROM supplier WHERE organisation_id = $1 AND (lower(email) = $2 OR $3 = ANY (email_domains)) ORDER BY (lower(email) = $2) DESC NULLS LAST, id LIMIT 1`, [org, address, domain]);
  return rows[0]?.id ?? null;
}

/** The supplier of that read name (spaces and case ignored), or a new one named by the file or the sender. */
async function supplierFor(sql: Sql, org: string, readName: string | null, from: string): Promise<string> {
  const display = /^\s*"?([^"<]+?)"?\s*</.exec(from)?.[1]?.trim() ?? null;
  const name = (readName ?? display ?? bareAddress(from).split("@")[1] ?? bareAddress(from)).trim().replace(/\s+/g, " ");
  const found = await sql<{ id: string }>(`SELECT id FROM supplier WHERE organisation_id = $1 AND lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')) = lower($2) ORDER BY id LIMIT 1`, [org, name]);
  if (found[0] !== undefined) return found[0].id;
  const id = newId("supplier");
  await sql(`INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans) VALUES ($1, $2, $3, NULL, '{}', '{}')`, [id, org, name]);
  return id;
}

/** BILL-25: address entity, supplier default, supplier's last bill, organisation's last bill, the person's entity. */
async function entityFor(sql: Sql, org: string, addressEntityId: string | null, supplierId: string, personId: string): Promise<string> {
  const one = async (text: string, values: unknown[]) => (await sql<{ id: string | null }>(text, values))[0]?.id ?? null;
  const last = `SELECT b.entity_id AS id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE e.organisation_id = $1`;
  const entities = (await sql<{ id: string }>(`SELECT id FROM entity WHERE organisation_id = $1 ORDER BY created_at, id`, [org])).map((r) => r.id);
  const chosen = chooseEntity(
    {
      addressEntityId,
      supplierDefaultEntityId: await one(`SELECT default_entity_id AS id FROM supplier WHERE id = $1`, [supplierId]),
      supplierLastBillEntityId: await one(`${last} AND b.supplier_id = $2 ORDER BY b.created_at DESC LIMIT 1`, [org, supplierId]),
      organisationLastBillEntityId: await one(`${last} ORDER BY b.created_at DESC LIMIT 1`, [org]),
      personEntityId: await one(`SELECT entity_id AS id FROM person_entity WHERE person_id = $1 AND organisation_id = $2 ORDER BY entity_id LIMIT 1`, [personId, org]),
    },
    entities,
  );
  if (chosen === null) throw new ApiFailure("conflict", "the organisation has no entity to file this bill in");
  return chosen;
}
