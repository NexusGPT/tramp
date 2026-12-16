import { z } from "zod";
import { Email, IsoDateTime, MovementId, SignedFileLink } from "../primitives.js";
import { OpenItem, SupplierRequest } from "../stores.js";

export const DraftRequestBody = z.object({ movementId: MovementId }).strict();
/**
 * The email before it leaves (Ask supplier). `tapToken` is a one-time code that only this draft answer carries:
 * a send without it is refused, so no supplier email leaves without the person's tap (high-risk row).
 */
export const RequestDraft = z
  .object({
    movementId: MovementId,
    to: Email,
    from: Email.describe("The entity's own mailbox."),
    subject: z.string(),
    body: z.string(),
    attachment: z
      .object({ fileName: z.literal("expected-document.pdf"), pages: z.number().int().min(1), link: SignedFileLink })
      .strict(),
    tapToken: z.string().min(16),
    tapTokenExpiresAt: IsoDateTime,
  })
  .strict();

export const SendRequestBody = z
  .object({
    movementId: MovementId,
    to: Email,
    subject: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
    tapToken: z.string().min(16),
  })
  .strict();
export const SendRequestResponse = z.object({ request: SupplierRequest, openItem: OpenItem }).strict();
