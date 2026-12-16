import { z } from "zod";
import { EntityId, IsoMonth, SignedFileLink } from "../primitives.js";

export const ExportParams = z.object({ entityId: EntityId, month: IsoMonth }).strict();
/** One zip per entity and month: one file per matched document plus a CSV of every movement with its state. */
export const ExportResponse = z
  .object({
    download: SignedFileLink,
    documents: z.number().int().min(0),
    rows: z.number().int().min(0).describe("CSV rows = movements of the month."),
  })
  .strict();
