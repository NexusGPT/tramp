import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertForm, replaceOpenForms } from "../adapters/form-store.js";
import { getDraft, markSent, useTap } from "../adapters/request-store.js";
import { newSecret, newV2Id, parseOr400, sha256 } from "../domain/basics.js";
import { SUP_LINK_DAYS } from "../domain/constants.js";
import { instantAfterMinutes } from "../domain/dates.js";
import { formLink, LINK_MARK, needsForm } from "../domain/request-text.js";
import { SendRequestBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { learnSentEmail } from "./learn-sent-email.js";

/**
 * POST /v1/suppliers/{supplierId}/requests (SUP-24, HR-SUP-07): sends the draft ONLY with its tap token, used once,
 * in the same transaction as the send. No token, a used one, an expired one or another person's answers
 * `not_allowed` and no mail leaves. A request that asks for details gets a NEW one-use form link valid SUP_LINK_DAYS;
 * every earlier open link of the supplier is replaced ("This link has expired"). The link is written into the email
 * and answered here once; only its hash is stored. The sent address becomes a confirmed contact (rule L4).
 */
export async function sendSupplierRequest(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(SendRequestBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  if (b.tapToken === undefined) throw new ApiFailure("not_allowed", "a supplier request leaves only after your tap: send the draft's tap token");
  const tapToken = b.tapToken;
  const id = b.draft.outsideMessageId;
  const now = d.ports.clock.now();
  return inTransaction(pool, async (tx) => {
    const draft = await getDraft(tx, organisationId, supplierId, id);
    if (draft === null) throw notFound();
    if (!(await useTap(tx, { sha256: sha256(tapToken), personId, supplierId, outsideMessageId: id, now }))) {
      throw new ApiFailure("not_allowed", "this tap token is used, expired, or not yours for this draft: draft the request again");
    }
    if (draft.state !== "draft") throw new ApiFailure("conflict", `the request is already ${draft.state}`);
    let link: string | null = null;
    let linkSha: string | null = null;
    let expiresAt: string | null = null;
    if (draft.asks.some(needsForm)) {
      const token = newSecret();
      link = formLink(d.env.TRAMP_PUBLIC_URL, token);
      linkSha = sha256(token);
      expiresAt = instantAfterMinutes(now, SUP_LINK_DAYS * 24 * 60);
      await replaceOpenForms(tx, organisationId, supplierId);
      await insertForm(tx, { id: newV2Id("sfm"), organisationId, supplierId, outsideMessageId: id, asks: draft.asks, linkSha256: linkSha, expiresAt });
    }
    const text = link === null ? draft.text : draft.text.replace(LINK_MARK, link);
    let messageId: string;
    try {
      messageId = (await d.ports.mail.send({ from: draft.fromMailbox, to: draft.toAddress, subject: draft.subjectLine, body: text, attachments: [] })).messageId;
    } catch (error) {
      throw new ApiFailure("upstream_down", `the mailbox did not send the request: ${error instanceof Error ? error.message : String(error)}`);
    }
    await markSent(tx, { id, sentBy: personId, sentAt: now, linkSha256: linkSha, expiresAt, providerMessageId: messageId });
    await learnSentEmail(tx, { organisationId, supplierId, email: draft.toAddress, requestId: id });
    return { id, outsideMessage: { id, state: "sent", to: draft.toAddress, sentAt: now, asks: draft.asks, linkExpiresAt: expiresAt }, formLink: link };
  });
}
