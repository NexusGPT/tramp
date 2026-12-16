import { UploadedFile } from "@tramp/contracts";
import { z } from "zod";
import { CAPTURE_SOURCES } from "./domain/capture.js";

/**
 * The bodies and queries of mobile-home's requests, parsed at the boundary (version 2 bodies are open in the
 * contract until this part freezes them: docs/CONTRACT-V2.md "Open until frozen"; the frozen form goes back to the
 * contract seat in the handoff). Every object is strict: an unknown key is refused (400 invalid).
 */
const Place = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(0).max(1), height: z.number().min(0).max(1) }).strict();
export const FoundDetailIn = z
  .object({ detail: z.enum(["amount", "supplier", "date", "reference", "iban"]), value: z.string().min(1).max(200), place: Place, via: z.enum(["text", "qr_code"]), checksumOk: z.boolean().optional() })
  .strict();

export const CreateCaptureBody = z
  .object({
    file: UploadedFile,
    clientCaptureId: z.string().min(8).max(100),
    source: z.enum(CAPTURE_SOURCES),
    takenAt: z.string().datetime({ offset: true }),
    forPersonId: z.string().regex(/^per_[0-9a-z]{6,40}$/).optional(),
    target: z.object({ subjectType: z.enum(["movement", "expense", "bill"]), subjectId: z.string().regex(/^[a-z]{2,4}_[0-9a-z]{6,40}$/) }).strict().optional(),
    foundDetails: z.array(FoundDetailIn).max(20).default([]),
    autoTaken: z.boolean().default(false),
  })
  .strict();

export const WidgetQuery = z
  .object({ kind: z.enum(["spend_limit", "budget_line", "waiting"]), id: z.string().regex(/^[a-z]{2,4}_[0-9a-z]{6,40}$/).optional() })
  .strict();

export const DocumentParams = z.object({ documentId: z.string().regex(/^doc_[0-9a-z]{6,40}$/) }).strict();

export const CaptureListQuery = z
  .object({ outcome: z.enum(["looking", "matched", "pay_back_drafted", "not_read", "given_up"]).optional(), from: z.string().date().optional(), cursor: z.string().regex(/^cap_[0-9a-z]{6,40}$/).optional() })
  .strict();

export const MonthQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).strict();

export const CaptureParams = z.object({ captureId: z.string().regex(/^cap_[0-9a-z]{6,40}$/) }).strict();
