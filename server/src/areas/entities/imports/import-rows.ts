import { Iban } from "@tramp/contracts";
import { z } from "zod";
import { EntityDetails, checkDetails } from "../entities/entity-input.js";
import { ENTITY_COUNTRY, ENTITY_HOME_CURRENCY } from "../columns.js";
import { plainIban } from "../input.js";

/** multi-entity.md constant: at most 500 rows per import (Ramp's upload limit). */
export const ENT_IMPORT_MAX_ROWS = 500;

/** One row of an import: the 5.2 Details fields, the bank account, where each value was read, and its problems. */
export const ImportRow = z.object({
  index: z.number().int().min(1),
  /** The values as read or typed; checked again at every change and at Confirm. */
  fields: z.record(z.string(), z.unknown()),
  readFrom: z.string(),
  confidence: z.number().min(0).max(1).nullable(),
  problems: z.array(z.string()),
});
export type ImportRow = z.infer<typeof ImportRow>;

/** The fields of a row as an entity is written from them. */
export const RowFields = EntityDetails.extend({ iban: Iban.nullable().optional() });

/** The sheet's column names (snake case of 5.2, as in a typed sheet or an export) to the fields. */
const COLUMN: Record<string, string> = {
  name: "name", legal_name: "legalName", trade_name: "tradeName", description: "description", country: "country",
  enterprise_number: "enterpriseNumber", vat_number: "vatNumber", website: "website", home_currency: "homeCurrency", iban: "iban",
};

/** The lines of a CSV sheet (comma or semicolon, first line the header) into raw rows; quotes are not supported. */
export function sheetRows(text: string): Array<{ index: number; raw: Record<string, string> }> {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  const sep = (lines[0] ?? "").includes(";") ? ";" : ",";
  const header = (lines[0] ?? "").split(sep).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return lines.slice(1).map((line, i) => {
    const cells = line.split(sep);
    const raw: Record<string, string> = {};
    header.forEach((h, j) => {
      const field = COLUMN[h];
      const value = (cells[j] ?? "").trim();
      if (field !== undefined && value !== "") raw[field] = value;
    });
    return { index: i + 1, raw };
  });
}

/** One row checked: the shape, the 5.2 checks, a currency and a bank account that are not already the group's. */
export function checkRow(index: number, raw: Record<string, unknown>, readFrom: string, taken: { names: Set<string>; ibans: Set<string> }): ImportRow {
  const problems: string[] = [];
  const parsed = RowFields.safeParse(raw);
  if (!parsed.success) for (const i of parsed.error.issues) problems.push(`${i.path.map(String).join(".") || "row"}: ${i.message}`);
  if (parsed.success) {
    try {
      checkDetails(parsed.data, { country: ENTITY_COUNTRY, homeCurrency: parsed.data.homeCurrency ?? ENTITY_HOME_CURRENCY, allowedCurrencies: parsed.data.allowedCurrencies ?? [parsed.data.homeCurrency ?? ENTITY_HOME_CURRENCY] });
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
    if (!parsed.data.name) problems.push("name: an entity needs a name");
    if (parsed.data.name && taken.names.has(parsed.data.name.toLowerCase())) problems.push(`name: ${parsed.data.name} is already an entity or another row`);
    if (parsed.data.iban && taken.ibans.has(plainIban(parsed.data.iban))) problems.push(`iban: ${parsed.data.iban} is already an account of the group or another row`);
  }
  return { index, fields: { ...raw }, readFrom, confidence: null, problems };
}

/** Every row checked again in order: names and accounts taken by the group, then by the rows before. */
export function checkRows(rows: ReadonlyArray<{ index: number; fields: Record<string, unknown>; readFrom: string }>, group: { names: string[]; ibans: string[] }): ImportRow[] {
  const taken = { names: new Set(group.names.map((n) => n.toLowerCase())), ibans: new Set(group.ibans.map(plainIban)) };
  return rows.map((r) => {
    const row = checkRow(r.index, r.fields, r.readFrom, taken);
    if (typeof row.fields.name === "string") taken.names.add(row.fields.name.toLowerCase());
    if (typeof row.fields.iban === "string") taken.ibans.add(plainIban(row.fields.iban));
    return row;
  });
}
