import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";
import { REPORT_NAME_MAX, SHARE_MAX_RECIPIENTS } from "./constants.js";

/**
 * The frozen bodies and queries of this part's requests (docs/spec/dashboards.md section 6, In column). The contract
 * keeps them open until the area freezes them (docs/CONTRACT-V2.md "Requests"); these are handed back to the
 * contract seat in the handoff. A wrong input answers `invalid` naming each field.
 */
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Name = z.string().trim().min(1).max(REPORT_NAME_MAX);
const Id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`));
export const Period = z.object({ from: IsoDate.nullable().default(null), to: IsoDate.nullable().default(null) }).strict();

export const CreateDashboardBody = z.object({ name: Name }).strict();
const LayoutItem = z.object({ reportId: Id("rpt"), x: z.number().int().min(0).max(23), y: z.number().int().min(0).max(999), w: z.number().int().min(1).max(12), h: z.number().int().min(1).max(24) }).strict();
export const UpdateDashboardBody = z.object({ name: Name.optional(), layout: z.array(LayoutItem).max(100).optional(), version: z.number().int().min(0) }).strict();
export const CopyBody = z.object({ name: Name.optional(), title: Name.optional(), dashboardId: Id("dsh").optional() }).strict();
export const SaveReportBody = z
  .object({ title: Name, definition: z.unknown(), dashboardId: Id("dsh").optional(), newDashboardName: Name.optional() })
  .strict()
  .refine((b) => (b.dashboardId === undefined) !== (b.newDashboardName === undefined), { message: "give dashboardId or newDashboardName, not both", path: ["dashboardId"] });
export const UpdateReportBody = z.object({ title: Name.optional(), definition: z.unknown().optional(), version: z.number().int().min(0) }).strict();
export const RunBody = z.object({ definition: z.unknown(), period: Period.nullable().default(null), reportId: Id("rpt").optional() }).strict();
export const DrillBody = z
  .object({ definition: z.unknown(), groups: z.record(z.string(), z.string().max(200)).default({}), periodStart: IsoDate.nullable().default(null), period: Period.nullable().default(null), reportId: Id("rpt").optional() })
  .strict();
export const ExportReportBody = z.object({ definition: z.unknown(), content: z.enum(["aggregated", "raw"]), period: Period.nullable().default(null), title: Name.optional() }).strict();
export const ApAgingQuery = z.object({ asOf: IsoDate.optional(), detail: z.enum(["true", "false"]).default("false") }).strict();
export const ShareSubject = z.object({ type: z.enum(["report", "dashboard"]), id: z.string().regex(/^(rpt|dsh)_[0-9a-z]{6,40}$/) }).strict();
export const CreateShareBody = z
  .object({ subject: ShareSubject, recipients: z.array(Id("per")).min(1).max(SHARE_MAX_RECIPIENTS), accessMode: z.enum(["sender_view", "own_permissions"]) })
  .strict();
export const ListSharesQuery = z.object({ subjectType: z.enum(["report", "dashboard"]), subjectId: z.string().regex(/^(rpt|dsh)_[0-9a-z]{6,40}$/) }).strict();

/** Parses an input with its schema; every problem becomes a field of the `invalid` answer. */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, at: string): T {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((i) => ({ path: `/${[at, ...i.path].join("/")}`, problem: i.message }));
  throw new ApiFailure("invalid", `the ${at} does not match this request's shape`, { fields });
}
