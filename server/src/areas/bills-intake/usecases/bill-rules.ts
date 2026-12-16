import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { Sql } from "../store.js";
import { ensureIntakeSetting } from "./intake-settings.js";
import { partsOf } from "./kit.js";

/**
 * GET and PUT /v1/bill-rules (getBillRules, updateBillRules): `bill_setting` (bill-pay.md:410, one per organisation)
 * holds the submission rules (BILL-32), the review policy text (BILL-34), the restart list (BILL-47), approver editing
 * (BILL-45) and the sync moment (BILL-88); auto-submit lives in `intake_setting`. A change of supplier, total, bank
 * account or payment date always restarts approvals: the admin adds fields to that list, never removes these four.
 */
export const ALWAYS_RESTART = ["supplier", "total", "iban", "paymentDate"] as const;
const RestartField = z.enum([...ALWAYS_RESTART, "number", "description", "orderNumber", "dueOn", "reference", "vat", "lines", "coding", "paymentMethod", "entity"]);
export const UpdateRulesBody = z
  .object({
    submissionRules: z.array(z.record(z.string(), z.unknown())).max(200),
    reviewPolicyText: z.string().max(20000),
    restartList: z.array(RestartField).max(20),
    approverEditing: z.enum(["off", "on"]),
    syncMoment: z.enum(["at_creation", "after_approval"]),
    autoSubmit: z.enum(["off", "after_2", "after_1", "immediately"]),
  })
  .partial()
  .strict();

interface Row {
  submission_rules: unknown[];
  review_policy_text: string;
  restart_list: string[];
  approver_editing: "off" | "on";
  sync_moment: "at_creation" | "after_approval";
  updated_by: string | null;
  updated_at: string | null;
}
const DEFAULTS: Row = { submission_rules: [], review_policy_text: "", restart_list: [], approver_editing: "off", sync_moment: "after_approval", updated_by: null, updated_at: null };

async function current(sql: Sql, org: string): Promise<Row> {
  const rows = await sql<Row>(`SELECT submission_rules, review_policy_text, restart_list, approver_editing, sync_moment, updated_by, updated_at FROM bill_setting WHERE organisation_id = $1`, [org]);
  return rows[0] ?? DEFAULTS;
}

async function view(sql: Sql, org: string) {
  const r = await current(sql, org);
  const autoSubmit = (await sql<{ a: string }>(`SELECT auto_submit AS a FROM intake_setting WHERE organisation_id = $1`, [org]))[0]?.a ?? "off";
  return {
    id: org, submissionRules: r.submission_rules, reviewPolicyText: r.review_policy_text, restartList: [...ALWAYS_RESTART, ...r.restart_list],
    approverEditing: r.approver_editing, syncMoment: r.sync_moment, autoSubmit, updatedBy: r.updated_by, updatedAt: r.updated_at,
  };
}

export async function getBillRules(ctx: UseCaseContext) {
  const { session, sql } = partsOf(ctx);
  return view(sql, session.organisationId);
}

export async function updateBillRules(ctx: UseCaseContext, body: z.infer<typeof UpdateRulesBody>) {
  const { session, sql } = partsOf(ctx);
  const org = session.organisationId;
  if (body.restartList !== undefined) {
    const dropped = ALWAYS_RESTART.filter((f) => !body.restartList?.includes(f));
    if (dropped.length > 0) throw new ApiFailure("invalid", `${dropped.join(", ")} always restart approvals: they stay in the list`, { fields: [{ path: "/body/restartList", problem: "removes a fixed field" }] });
  }
  const was = await current(sql, org);
  const added = body.restartList === undefined ? was.restart_list : [...new Set(body.restartList.filter((f) => !(ALWAYS_RESTART as readonly string[]).includes(f)))];
  await sql(
    `INSERT INTO bill_setting (organisation_id, submission_rules, review_policy_text, restart_list, approver_editing, sync_moment, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, $4::jsonb, $5, $6, $7, $8::timestamptz)
     ON CONFLICT (organisation_id) DO UPDATE SET submission_rules = EXCLUDED.submission_rules, review_policy_text = EXCLUDED.review_policy_text, restart_list = EXCLUDED.restart_list,
       approver_editing = EXCLUDED.approver_editing, sync_moment = EXCLUDED.sync_moment, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
    [org, JSON.stringify(body.submissionRules ?? was.submission_rules), body.reviewPolicyText ?? was.review_policy_text, JSON.stringify(added), body.approverEditing ?? was.approver_editing,
      body.syncMoment ?? was.sync_moment, session.personId, ctx.ports.clock.now()],
  );
  if (body.autoSubmit !== undefined) {
    await ensureIntakeSetting(sql, org);
    await sql(`UPDATE intake_setting SET auto_submit = $2 WHERE organisation_id = $1`, [org, body.autoSubmit]);
  }
  return view(sql, org);
}
