import { z } from "zod";
import type { CustomColumn } from "../adapters/custom-schema-store.js";

/** Native records a custom column can extend or link to (developer-platform.md 7.4). */
export const NATIVE_TABLES: readonly string[] = [
  "person", "entity", "department", "location", "supplier", "bill", "movement", "pay_back", "purchase_request",
  "purchase_order", "contract", "trip", "spend_limit", "budget_line", "accounting_field_option",
];

/** An api name: lowercase letters, digits and underscores, starting with a letter. */
export const ApiName = z.string().regex(/^[a-z][a-z0-9_]{1,62}$/);

export const CreateTableBody = z
  .object({ kind: z.enum(["native_extension", "custom"]), apiName: ApiName, label: z.string().trim().min(1).max(120), nativeTable: z.string().optional() })
  .strict()
  .refine((b) => (b.kind === "native_extension") === (b.nativeTable !== undefined && NATIVE_TABLES.includes(b.nativeTable)), {
    message: "a native extension names one record of section 7.4; a custom table names none",
    path: ["nativeTable"],
  });

export const AddColumnBody = z
  .object({
    apiName: ApiName,
    label: z.string().trim().min(1).max(120),
    type: z.enum(["text", "number", "date", "bool", "pick", "link"]),
    linkTable: z.string().optional(),
    options: z.array(z.string().min(1).max(120)).min(1).optional(),
  })
  .strict()
  .refine((b) => b.type !== "pick" || b.options !== undefined, { message: "a pick list needs its options", path: ["options"] })
  .refine((b) => b.type !== "link" || (b.linkTable !== undefined && NATIVE_TABLES.includes(b.linkTable)), { message: "a link names one record of section 7.4", path: ["linkTable"] });

export const RenameBody = z.object({ apiName: ApiName }).strict();

/** Why `value` does not fit `column`, or null (DEV-42: a number column refuses "abc"). null clears a cell. */
export function cellProblem(column: CustomColumn, value: unknown): string | null {
  if (value === null) return null;
  switch (column.type) {
    case "text":
      return typeof value === "string" && value.length <= 4000 ? null : "text of at most 4000 characters";
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : "a number";
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? null : "a date YYYY-MM-DD";
    case "bool":
      return typeof value === "boolean" ? null : "true or false";
    case "pick":
      return typeof value === "string" && (column.options ?? []).includes(value) ? null : `one of ${(column.options ?? []).join(", ")}`;
    case "link":
      return typeof value === "string" && /^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/.test(value) ? null : "a record id";
  }
}

/** Every wrong cell of a values object, against the table's columns (an unknown column is wrong too). */
export function valuesProblems(columns: readonly CustomColumn[], values: Record<string, unknown>, at: string): Array<{ path: string; problem: string }> {
  const byName = new Map(columns.map((c) => [c.apiName, c]));
  const out: Array<{ path: string; problem: string }> = [];
  for (const [name, value] of Object.entries(values)) {
    const column = byName.get(name);
    const why = column === undefined ? "no such column" : cellProblem(column, value);
    if (why !== null) out.push({ path: `${at}/${name}`, problem: why });
  }
  return out;
}
