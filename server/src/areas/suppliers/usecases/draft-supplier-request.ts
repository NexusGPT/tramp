import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { contactsOf } from "../adapters/contact-store.js";
import { insertDraft, insertTap } from "../adapters/request-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { newSecret, newV2Id, parseOr400, sha256 } from "../domain/basics.js";
import { SUP_LINK_DAYS, SUP_TAP_MINUTES } from "../domain/constants.js";
import { addDays, instantAfterMinutes } from "../domain/dates.js";
import { requestSubject, requestText } from "../domain/request-text.js";
import { DraftRequestBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

/**
 * POST /v1/suppliers/{supplierId}/requests/drafts (SUP-24): the email the person reviews, written as an
 * `outside_message` draft from the entity's own mailbox to the supplier's default contact, and ONE tap token for this
 * person, this draft and this supplier, valid SUP_TAP_MINUTES. The token is answered here once and only its hash is
 * stored. Errors: `invalid` when the entity has no mailbox or the supplier no email.
 */
export async function draftSupplierRequest(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(DraftRequestBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  const supplier = await getSupplierRow(pool, organisationId, supplierId);
  if (supplier === null) throw notFound();
  const entity = (await pool.query<{ name: string; mailbox: string | null }>(`SELECT name, mailbox FROM entity WHERE id = $1 AND organisation_id = $2`, [b.entityId, organisationId])).rows[0];
  if (!entity) throw notFound();
  if (entity.mailbox === null) throw new ApiFailure("invalid", "this entity has no mailbox to send from: connect one in Settings");
  const contact = (await contactsOf(pool, organisationId, supplierId)).find((c) => c.isDefault && c.email);
  const to = contact?.email ?? supplier.email;
  if (!to) throw new ApiFailure("invalid", "the supplier has no email: add a contact with an email first", { fields: [{ path: "/supplierId", problem: "no contact email" }] });
  const now = d.ports.clock.now();
  const linkEndsOn = addDays(d.ports.clock.today(), SUP_LINK_DAYS);
  const id = newV2Id("req");
  const tapToken = newSecret();
  const draft = { toAddress: to, fromMailbox: entity.mailbox, subjectLine: requestSubject(entity.name), text: requestText(entity.name, b.asks, linkEndsOn), asks: b.asks };
  await inTransaction(pool, async (tx) => {
    await insertDraft(tx, { id, entityId: b.entityId, supplierId, state: "draft", ...draft });
    await insertTap(tx, { sha256: sha256(tapToken), personId, supplierId, outsideMessageId: id, expiresAt: instantAfterMinutes(now, SUP_TAP_MINUTES), createdAt: now });
  });
  return { id, outsideMessageId: id, to, from: entity.mailbox, subjectLine: draft.subjectLine, text: draft.text, asks: b.asks, linkEndsOn, tapToken };
}
