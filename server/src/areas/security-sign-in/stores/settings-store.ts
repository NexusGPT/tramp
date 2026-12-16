import type { CoreDatabase } from "../../../core/index.js";
import type { MethodsByRole } from "../methods.js";
import { idWith, storeCall } from "./store-call.js";

export interface SecuritySettingRow {
  methodsByRole: MethodsByRole | null;
  methodExceptions: string[];
  strictTwoStep: boolean;
  inviteExpiryDays: number | null;
  scimRemovalWaitDays: number | null;
}

/**
 * The ONE reader of the two day counts. The contract stores them as text today and as integers after
 * contract-fix-v2; both read here, so no other line of this area depends on that type.
 */
export function dayCountOf(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  return Number.isInteger(n) ? n : null;
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** security_setting: one row per organisation (DM-Q6). Absent: the defaults (no saved methods, strict off). */
export async function readSecuritySetting(db: CoreDatabase, organisationId: string): Promise<SecuritySettingRow> {
  const row = await storeCall("security_setting.methods_by_role", async () =>
    (
      await db.pool.query<Record<string, unknown>>(
        `SELECT methods_by_role, method_exceptions, strict_two_step, invite_expiry_days, scim_removal_wait_days FROM security_setting WHERE organisation_id = $1`,
        [organisationId],
      )
    ).rows[0],
  );
  return {
    methodsByRole: (row?.["methods_by_role"] as MethodsByRole | null | undefined) ?? null,
    methodExceptions: listOf(row?.["method_exceptions"]),
    strictTwoStep: row?.["strict_two_step"] === true,
    inviteExpiryDays: dayCountOf(row?.["invite_expiry_days"]),
    scimRemovalWaitDays: dayCountOf(row?.["scim_removal_wait_days"]),
  };
}

/** Saves the methods, exceptions and strict switch of an organisation (the day counts are svc-security-roles'). */
export async function saveSecuritySetting(
  db: CoreDatabase,
  organisationId: string,
  input: { methodsByRole: MethodsByRole; methodExceptions: string[]; strictTwoStep: boolean },
): Promise<void> {
  await storeCall("security_setting.methods_by_role", () =>
    db.pool.query(
      `INSERT INTO security_setting (id, organisation_id, methods_by_role, method_exceptions, strict_two_step) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organisation_id) DO UPDATE SET methods_by_role = EXCLUDED.methods_by_role, method_exceptions = EXCLUDED.method_exceptions,
         strict_two_step = EXCLUDED.strict_two_step`,
      [idWith("secs"), organisationId, JSON.stringify(input.methodsByRole), input.methodExceptions, input.strictTwoStep],
    ),
  );
}
