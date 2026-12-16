import { z } from "zod";
import { EXPORT_MESSAGE_MAX, REPORT_NAME_MAX } from "./constants.js";
import { EXPORT_DATASETS } from "./export-file.js";
import { Schedule } from "./schedule.js";

/** The frozen bodies of the scheduled-export and export-target requests (section 6), handed back to the contract seat. */
const Id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`));

const ExportFields = {
  name: z.string().trim().min(1).max(REPORT_NAME_MAX),
  entityId: Id("ent").nullable().default(null),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("report"), reportId: Id("rpt") }).strict(),
    z.object({ kind: z.literal("dataset"), dataset: z.enum(EXPORT_DATASETS) }).strict(),
  ]),
  content: z.enum(["aggregated", "raw"]).default("raw"),
  destination: z.discriminatedUnion("kind", [
    // A recipient is a PERSON of the organisation, by id: an email address is refused (section 9).
    z.object({ kind: z.literal("people"), recipientPersonIds: z.array(Id("per")).min(1).max(50) }).strict(),
    z.object({ kind: z.literal("sftp"), exportTargetId: Id("xtg"), folder: z.string().max(200).nullable().default(null) }).strict(),
    z.object({ kind: z.literal("bucket"), exportTargetId: Id("xtg"), folder: z.string().max(200).nullable().default(null) }).strict(),
  ]),
  message: z.string().max(EXPORT_MESSAGE_MAX).nullable().default(null),
  schedule: Schedule,
  notifyOn: z.enum(["none", "failed", "successful", "all"]).default("none"),
};

export const CreateExportBody = z.object(ExportFields).strict();
export const UpdateExportBody = z
  .object({
    name: ExportFields.name.optional(),
    schedule: Schedule.optional(),
    message: z.string().max(EXPORT_MESSAGE_MAX).nullable().optional(),
    notifyOn: z.enum(["none", "failed", "successful", "all"]).optional(),
    state: z.enum(["on", "off"]).optional(),
    updatedAt: z.string().min(10),
  })
  .strict();
export const PreviewExportBody = z
  .object({ source: ExportFields.source, content: ExportFields.content, entityId: ExportFields.entityId })
  .strict();
export const RunsQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) }).strict();

export const CreateTargetBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sftp"), name: z.string().trim().min(1).max(80), host: z.string().min(1).max(255), port: z.number().int().min(1).max(65535).default(22), userName: z.string().min(1).max(120), folder: z.string().max(200).default("/"), secret: z.string().min(1).max(8192) }).strict(),
  z.object({ kind: z.literal("bucket"), name: z.string().trim().min(1).max(80), endpoint: z.string().url().max(255), region: z.string().min(1).max(60), bucket: z.string().min(1).max(255), prefix: z.string().max(255).default(""), secret: z.string().min(1).max(8192) }).strict(),
]);
export type CreateTargetBody = z.infer<typeof CreateTargetBody>;
