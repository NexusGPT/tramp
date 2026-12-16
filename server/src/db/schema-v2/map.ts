/**
 * The column map of version 2: how each record of contracts/src/v2 (V2.V2_RECORDS) becomes one table.
 * ONE source for the migration generator (generate.ts), the Drizzle mirror (tables.ts, generated) and the
 * check (verify-v2.ts), so the three cannot disagree.
 *
 * Rules (docs/CONTRACT.md "Stores and columns", docs/CONTRACT-V2.md "Records", contracts/src/v2/money.ts):
 * - table = the data-map name; column = the field name in snake_case, in the contract's field order;
 * - Money x = x_cents bigint (>= 0) + x_currency (tramp's currency list); SignedMoney adds x_sign
 *   ('positive' | 'negative', zero is positive); Rate x = x_micros bigint + x_currency + x_per;
 * - an id field ('<prefix>_' + 6 to 40 lowercase letters or digits) is text with that pattern, and a foreign key
 *   when a table of version 1 or 2 owns the prefix; `id` is the primary key;
 * - IsoDate = date, IsoDateTime = timestamptz; IsoMonth, IsoWeek, IBAN and polymorphic ids keep their pattern;
 * - enum = text guarded by CHECK; boolean = boolean; an integer = integer, or bigint when its maximum is past
 *   2^31 - 1; a non-integer number = double precision; an array of strings = text[]; any other shape = jsonb;
 * - a nullable field is a nullable column (a nullable Money: its parts are null together); every other is NOT NULL.
 * - Length limits of the contract are kept, except a maximum of 0 (a generator artefact, reported to the lead).
 */
import { V2 } from "@tramp/contracts";

// zod 4 internals are read structurally: the record schemas are plain zod objects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Z = any;

/** The data-map records with no table of their own in 0003 (docs/DATA-MAP.md, "Version 2"). */
export const NOT_A_TABLE: Readonly<Record<string, string>> = {
  budget_snapshot: "a jsonb column of approval_flow (DM-Q1)",
  close_package: "a FILE in storage beside the database (data map: 'none (a file)')",
  session: "Better Auth's own table, created by 0001_stores.sql",
};

/** Version 1 tables by id prefix (server/migrations/0001_stores.sql). */
export const V1_PREFIX_TABLE: Readonly<Record<string, string>> = {
  org: "organisation", ent: "entity", per: "person", con: "connection", mv: "movement", doc: "document",
  pair: "pair", oi: "open_item", req: "request", dup: "duplicate", sup: "supplier", bill: "bill",
  apr: "approval", po: "payment_order", evt: "event_log",
};

/**
 * Id columns that keep the contract's pattern but get NO foreign key, because the prefix the contract gives them
 * names a table the area file does not mean (a contract defect, reported to the lead; fixed by a contract change
 * and a later migration, never by editing 0003).
 */
export const NO_FOREIGN_KEY: Readonly<Record<string, string>> = {};

/**
 * Foreign keys checked at COMMIT, not at each statement: two tables that point at each other with NOT NULL columns,
 * so the first row of each can only go in together, in one transaction.
 */
export const DEFERRED_FOREIGN_KEY: Readonly<Record<string, string>> = {
  "workbook.current_version_id":
    "a workbook needs its current version and a version needs its workbook (sheets.md 5.1 and 5.2): both rows go in one transaction",
};

/** Column defaults the area files state ("default empty"); written as the column's SQL DEFAULT. */
export const COLUMN_DEFAULTS: Readonly<Record<string, string>> = {
  "ai_key.labels": "'{}'",
  "ai_limit.extra_recipients": "'{}'",
  "ai_limit.excluded_key_ids": "'{}'",
  "ai_limit.thresholds": "'{50,75,100}'",
};

/** Checks over several columns the area files state. */
export const TABLE_CHECKS: Readonly<Record<string, readonly string[]>> = {
  ai_limit_alert: ["(subject_person_id IS NULL) <> (ai_key_id IS NULL)"],
  sign_in_approval: ["cardinality(choices) = 3"],
};

/** One-row-per-owner rules the data map states (DM-Q6, DM-Q7). */
export const ONE_ROW_PER: Readonly<Record<string, { columns: string[]; why: string }>> = {
  pay_back_setting: { columns: ["entity_id"], why: "DM-Q7: one row per entity" },
  security_setting: { columns: ["organisation_id"], why: "DM-Q6: one row per organisation" },
};

/**
 * Unique keys the area parts name (docs/CORE-SEAMS-V2.md, the lead's relays of 15-16 Dec). Plain column lists become a
 * UNIQUE constraint; a key with `where` or an expression (`lower(address)`) becomes a unique index.
 */
export const UNIQUE_KEYS: Readonly<Record<string, readonly { columns: string[]; where?: string; name?: string; nullsNotDistinct?: true; why: string }[]>> = {
  intake_mail: [{ columns: ["connection_id", "message_id"], why: "svc-intake: one log row per message of a mailbox" }],
  dev_token: [{ columns: ["token_sha256"], why: "svc-developer: a token hash names one token" }],
  dev_app: [{ columns: ["client_id"], why: "svc-developer: one app per client id" }],
  notice: [{ columns: ["organisation_id", "dedupe_key"], why: "svc-notices: one notice per dedupe key" }],
  notice_delivery: [{ columns: ["notice_id", "channel", "target"], why: "svc-notices: one delivery per notice, channel and target" }],
  notice_preference: [{ columns: ["person_id", "group", "channel"], why: "svc-notices: one preference per person, group and channel" }],
  export_run: [{ columns: ["scheduled_export_id", "due_at"], why: "svc-reports: one run per schedule and due time (REP-19)" }],
  capture: [{ columns: ["person_id", "client_capture_id"], why: "svc-mobile-home: a capture sent twice is stored once" }],
  cash_account: [{ columns: ["organisation_id", "bank_account_iban"], why: "svc-cash: one cash account per bank account" }],
  po_match: [{ columns: ["subject_type", "subject_id"], where: "state = 'confirmed'", why: "svc-purchasing: one confirmed match per subject" }],
  insight: [{ columns: ["organisation_id", "key"], why: "svc-reports: an insight key is unique per organisation (REP-21)" }],
  saved_view: [{ columns: ["owner_person_id", "table_key"], where: "is_default", why: "svc-reports: one default view per person and table" }],
  fx_rate: [{ columns: ["currency", "rate_date"], why: "svc-entities: one rate per currency and day (ENT-HR-08)" }],
  intake_address: [{ columns: ["organisation_id", "lower(address)", "coalesce(route_value, '')"], why: "svc-intake: one address and route per organisation" }],
  site_use: [{ columns: ["person_id", "domain", "day"], why: "svc-intake: once per person, domain and day" }],
  custom_table: [{ columns: ["organisation_id", "api_name"], why: "svc-developer" }],
  custom_column: [{ columns: ["table_id", "api_name"], why: "svc-developer" }],
  custom_row: [
    { columns: ["table_id", "external_key"], why: "svc-developer" },
    { columns: ["table_id", "native_record_id"], why: "svc-developer: one extension row per native record" },
  ],
  verified_domain: [{ columns: ["organisation_id", "domain"], why: "svc-developer" }],
  profile_share: [{ columns: ["token_sha256"], why: "svc-bills-portal: a share link's hash names one share" }],
  punchout_session: [{ columns: ["request_id"], where: "request_id IS NOT NULL", why: "svc-purchasing: one session gives one draft" }],
  // round 2: svc-budgets seam 7, budgets.md 5.7, svc-travel seam 5
  budget_link: [{ columns: ["budget_id", "subject_type", "subject_id"], why: "svc-budgets: one link per item and budget" }],
  budget_owner: [{ columns: ["budget_line_id", "person_id"], why: "svc-budgets" }],
  budget_line: [{ columns: ["budget_id", "path"], why: "svc-budgets: one line per path of a budget" }],
  limit_link: [{ columns: ["subject_type", "subject_id"], where: "verdict IS NOT NULL", why: "svc-budgets: one decided link per item" }],
  threshold_notice: [{ columns: ["subject_type", "subject_id", "period_start", "percent"], name: "threshold_notice_subject_period_percent_key",
    why: "svc-budgets; budgets.md: a job run twice sends nothing new" }],
  program_group: [{ columns: ["organisation_id", "lower(name)"], why: "svc-budgets: a name is unique in the organisation" }],
  budget: [{ columns: ["organisation_id"], where: "state = 'active'", name: "budget_one_active_key", why: "svc-budgets: one active budget per organisation" }],
  spend_limit_member: [{ columns: ["spend_limit_id", "person_id"], why: "budgets.md 5.7" }],
  trip_link: [{ columns: ["subject_type", "subject_id"], why: "svc-travel: one subject, one trip" }],
  // round 3 (the lead's list of 16 Dec)
  mail_reading: [{ columns: ["connection_id"], why: "extension.md:225: one row per mailbox link" }],
  chat_channel_rule: [{ columns: ["connection_id", "purpose"], why: "notifications.md:360" }],
  sender_address: [{ columns: ["organisation_id", "lower(email)"], why: "notifications.md:376: one address belongs to one person" }],
  passkey: [{ columns: ["credential_id"], why: "a credential is registered once" }],
  // svc-ai-cost core seam 8 (ai-cost.md section 5); NULLS NOT DISTINCT where a key column may be empty
  ai_key: [{ columns: ["connection_id", "external_id"], why: "ai-cost.md 5.2" }],
  ai_usage: [{ columns: ["connection_id", "usage_date", "ai_key_id", "provider_user_email", "model", "product", "configuration"], nullsNotDistinct: true,
    name: "ai_usage_import_row_key", why: "ai-cost.md 5.3: an import replaces its rows, never adds a copy (AIC-04)" }],
  ai_spike: [{ columns: ["person_id", "spike_date"], why: "ai-cost.md 5.8" }],
  ai_briefing: [{ columns: ["organisation_id", "week_start", "audience", "audience_ref"], nullsNotDistinct: true, name: "ai_briefing_week_audience_key", why: "ai-cost.md 5.9 (svc-ai-cost adds organisation_id)" }],
  ai_label: [{ columns: ["organisation_id", "lower(name)"], why: "ai-cost.md 5.11" }],
  ai_limit: [{ columns: ["organisation_id", "subject_type", "subject_id"], nullsNotDistinct: true, why: "svc-ai-cost: one limit per subject" }],
  ai_limit_alert: [{ columns: ["limit_id", "coalesce(subject_person_id, ai_key_id)", "period_start", "threshold"], name: "ai_limit_alert_subject_period_threshold_key",
    why: "ai-cost.md 5.7: one alert per threshold per period (AIC-24)" }],
};

export type Kind = "id" | "ref" | "pattern" | "text" | "enum" | "bool" | "int" | "bigint" | "float" | "date" | "instant" | "textArray" | "intArray" | "json";
export type Part = "value" | "cents" | "currency" | "sign" | "micros" | "per";

export interface Column {
  table: string;
  /** contract field (camelCase) and which part of it this column holds */
  field: string;
  part: Part;
  name: string;
  kind: Kind;
  notNull: boolean;
  /** SQL CHECK bodies on this column alone */
  checks: string[];
  /** enum values, when the column is an enum */
  values?: string[];
  /** the SQL DEFAULT (COLUMN_DEFAULTS) */
  defaultSql?: string;
  /** the prefix of an id column, and the table that owns it (null: no table owns it) */
  prefix?: string;
  refTable?: string | null;
}

export interface Table {
  record: string;
  name: string;
  /** the id prefix; null for a store keyed by its own columns (V2.V2_NATURAL_KEY) */
  prefix: string | null;
  /** the primary key columns: ["id"], or the natural key */
  primaryKey: string[];
  columns: Column[];
  /** CHECK bodies over several columns (Money parts null together; zero is positive) */
  tableChecks: string[];
  uniques: { name: string; columns: string[]; nullsNotDistinct?: boolean; why: string }[];
  /** partial or expression unique keys: unique indexes */
  uniqueIndexes: { name: string; columns: string[]; where?: string; why: string }[];
  foreignKeys: { name: string; column: string; refTable: string; deferred: boolean }[];
  indexes: { name: string; columns: string[] }[];
}

/** Postgres reserved words used as column names by the contract: written quoted in every statement. */
const RESERVED = new Set(["all", "analyse", "analyze", "and", "any", "array", "as", "asc", "asymmetric", "both", "case", "cast", "check",
  "collate", "column", "constraint", "create", "current_date", "current_role", "current_time", "current_timestamp", "current_user",
  "default", "deferrable", "desc", "distinct", "do", "else", "end", "except", "false", "fetch", "for", "foreign", "from", "grant",
  "group", "having", "in", "initially", "intersect", "into", "lateral", "leading", "limit", "localtime", "localtimestamp", "not",
  "null", "offset", "on", "only", "or", "order", "placing", "primary", "references", "returning", "select", "session_user", "some",
  "symmetric", "table", "then", "to", "trailing", "true", "union", "unique", "user", "using", "variadic", "when", "where", "window",
  "with", "authorization", "binary", "collation", "concurrently", "cross", "freeze", "full", "ilike", "inner", "is", "isnull", "join",
  "left", "like", "natural", "notnull", "outer", "overlaps", "right", "similar", "tablesample", "verbose"]);
/** A column name as SQL writes it: quoted when Postgres reserves the word (check, group, on). */
export const ident = (n: string) => (RESERVED.has(n) ? `"${n}"` : n);
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;
const INT32_MAX = 2_147_483_647;
const ID_RE = /^\^([a-z][a-z0-9]*)_\[0-9a-z\]\{6,40\}\$$/;

function unwrap(s: Z): { inner: Z; nullable: boolean } {
  let nullable = false;
  let cur = s;
  for (;;) {
    const t = cur.def.type;
    if (t === "nullable" || t === "optional") {
      nullable = true;
      cur = cur.def.innerType;
    } else if (t === "default" || t === "readonly") cur = cur.def.innerType;
    else if (t === "pipe") cur = cur.def.in;
    else return { inner: cur, nullable };
  }
}

const keysOf = (s: Z) => Object.keys(s.def.shape).sort().join(",");
const isMoney = (s: Z) => s.def.type === "object" && keysOf(s) === "cents,currency";
const isSigned = (s: Z) => s.def.type === "object" && keysOf(s) === "cents,currency,sign";
const isRate = (s: Z) => s.def.type === "object" && keysOf(s) === "currency,micros,per";

function prefixTables(): Record<string, string> {
  const out: Record<string, string> = { ...V1_PREFIX_TABLE };
  for (const [record, prefix] of Object.entries(V2.V2_ID_PREFIX as Record<string, string | null>)) {
    if (prefix && !(record in NOT_A_TABLE)) out[prefix] = record;
  }
  return out;
}

function enumValues(s: Z): string[] {
  return Object.values(s.def.entries as Record<string, string>);
}

function stringColumn(base: Omit<Column, "kind" | "checks">, s: Z, owners: Record<string, string>): Column {
  const bag = s._zod.bag ?? {};
  const name = ident(base.name);
  const checks: string[] = [];
  const patterns: string[] = [...((bag.patterns as Set<RegExp> | undefined) ?? [])].map((p) => p.source);
  if (bag.format === "date") return { ...base, kind: "date", checks };
  if (bag.format === "datetime") return { ...base, kind: "instant", checks };
  if (typeof bag.minimum === "number" && bag.minimum > 0) checks.push(`char_length(${name}) >= ${bag.minimum}`);
  if (typeof bag.maximum === "number" && bag.maximum > 0) checks.push(`char_length(${name}) <= ${bag.maximum}`);
  if (bag.format === "email") return { ...base, kind: "text", checks };
  const idMatch = patterns.length === 1 ? ID_RE.exec(patterns[0]!) : null;
  if (idMatch) {
    const prefix = idMatch[1]!;
    checks.unshift(`${name} ~ ${quote(patterns[0]!)}`);
    const refTable = `${base.table}.${name}` in NO_FOREIGN_KEY ? null : (owners[prefix] ?? null);
    if (name === "id") return { ...base, kind: "id", checks, prefix, refTable: null };
    return { ...base, kind: refTable ? "ref" : "pattern", checks, prefix, refTable };
  }
  if (patterns.length > 0) {
    for (const p of patterns) checks.unshift(`${name} ~ ${quote(p)}`);
    return { ...base, kind: "pattern", checks };
  }
  return { ...base, kind: "text", checks };
}

function columnsOf(table: string, field: string, schema: Z, owners: Record<string, string>): { columns: Column[]; checks: string[] } {
  const { inner, nullable } = unwrap(schema);
  const name = snake(field);
  const qn = ident(name);
  const base = { table, field, part: "value" as Part, name, notNull: !nullable };
  const t = inner.def.type;

  if (isMoney(inner) || isSigned(inner) || isRate(inner)) {
    const amountPart: Part = isRate(inner) ? "micros" : "cents";
    const parts: Column[] = [
      { ...base, part: amountPart, name: `${name}_${amountPart}`, kind: "bigint", checks: [`${name}_${amountPart} >= 0`] },
      { ...base, part: "currency", name: `${name}_currency`, kind: "enum", values: enumValues(inner.def.shape.currency), checks: [] },
    ];
    if (isSigned(inner)) parts.push({ ...base, part: "sign", name: `${name}_sign`, kind: "enum", values: enumValues(inner.def.shape.sign), checks: [] });
    if (isRate(inner)) parts.push({ ...base, part: "per", name: `${name}_per`, kind: "enum", values: enumValues(inner.def.shape.per), checks: [] });
    for (const p of parts) if (p.kind === "enum") p.checks.push(`${p.name} IN (${p.values!.map(quote).join(", ")})`);
    const checks: string[] = [];
    if (nullable) checks.push(pairwiseNullTogether(parts.map((p) => p.name)));
    if (isSigned(inner)) checks.push(`NOT (${name}_cents = 0 AND ${name}_sign = 'negative')`);
    return { columns: parts, checks };
  }

  if (t === "string") return { columns: [stringColumn(base, inner, owners)], checks: [] };
  if (t === "enum") {
    const values = enumValues(inner);
    return { columns: [{ ...base, kind: "enum", values, checks: [`${qn} IN (${values.map(quote).join(", ")})`] }], checks: [] };
  }
  if (t === "boolean") return { columns: [{ ...base, kind: "bool", checks: [] }], checks: [] };
  if (t === "number") {
    const bag = inner._zod.bag ?? {};
    const isInt = bag.format === "safeint" || bag.format === "int32" || bag.format === "int";
    if (!isInt) return { columns: [{ ...base, kind: "float", checks: [] }], checks: [] };
    const max = typeof bag.maximum === "number" ? bag.maximum : Number.MAX_SAFE_INTEGER;
    const min = typeof bag.minimum === "number" ? bag.minimum : null;
    const checks: string[] = [];
    if (min !== null && min > Number.MIN_SAFE_INTEGER) checks.push(`${qn} >= ${min}`);
    if (max < Number.MAX_SAFE_INTEGER) checks.push(`${qn} <= ${max}`);
    return { columns: [{ ...base, kind: max <= INT32_MAX ? "int" : "bigint", checks }], checks: [] };
  }
  if (t === "array") {
    const el = unwrap(inner.def.element).inner;
    if (el.def.type === "string" || el.def.type === "enum") return { columns: [{ ...base, kind: "textArray", checks: [] }], checks: [] };
    // a list of integers is integer[] (svc-ai-cost: ai_limit.thresholds), never jsonb
    if (el.def.type === "number" && ["safeint", "int32", "int"].includes(el._zod.bag?.format)) return { columns: [{ ...base, kind: "intArray", checks: [] }], checks: [] };
    return { columns: [{ ...base, kind: "json", checks: [] }], checks: [] };
  }
  // object, record, union, lazy (JsonValue): the owning area freezes the inner shape
  return { columns: [{ ...base, kind: "json", checks: [] }], checks: [] };
}

/** "(a IS NULL) = (b IS NULL) AND (b IS NULL) = (c IS NULL)": all parts null, or none. */
function pairwiseNullTogether(names: string[]): string {
  const pairs: string[] = [];
  for (let i = 0; i + 1 < names.length; i++) pairs.push(`(${names[i]} IS NULL) = (${names[i + 1]} IS NULL)`);
  return pairs.join(" AND ");
}

/** The tables of 0003, in V2_RECORDS order. */
export function v2Tables(): Table[] {
  const owners = prefixTables();
  const tables: Table[] = [];
  for (const [record, schema] of Object.entries(V2.V2_RECORDS as Record<string, Z>)) {
    if (record in NOT_A_TABLE) continue;
    const obj = unwrap(schema).inner;
    if (obj.def.type !== "object") throw new Error(`${record}: not an object schema`);
    const prefix = (V2.V2_ID_PREFIX as Record<string, string | null>)[record] ?? null;
    const natural = (V2.V2_NATURAL_KEY as Record<string, readonly string[] | undefined>)[record];
    if (!prefix && !natural) throw new Error(`${record}: no id prefix and no natural key`);
    const columns: Column[] = [];
    const tableChecks: string[] = [];
    for (const [field, fieldSchema] of Object.entries(obj.def.shape as Record<string, Z>)) {
      const got = columnsOf(record, field, fieldSchema, owners);
      columns.push(...got.columns);
      tableChecks.push(...got.checks);
    }
    if (prefix) {
      const idCol = columns.find((c) => c.name === "id");
      if (!idCol || idCol.kind !== "id" || idCol.prefix !== prefix) throw new Error(`${record}: id column missing or prefix differs`);
    } else {
      for (const k of natural!) if (!columns.some((c) => c.name === k && c.notNull)) throw new Error(`${record}: natural key column ${k} missing or nullable`);
    }
    const foreignKeys = columns
      .filter((c) => c.kind === "ref" && c.refTable)
      .map((c) => ({ name: `${record}_${c.name}_fkey`, column: c.name, refTable: c.refTable!, deferred: `${record}.${c.name}` in DEFERRED_FOREIGN_KEY }));
    const one = ONE_ROW_PER[record];
    const uniques: Table["uniques"] = one ? [{ name: `${record}_${one.columns.join("_")}_key`, columns: one.columns, why: one.why }] : [];
    const uniqueIndexes: Table["uniqueIndexes"] = [];
    for (const u of UNIQUE_KEYS[record] ?? []) {
      const bare = u.columns.map((c) => /^[a-z_0-9]+$/.test(c) ? c : /\(([a-z_0-9]+)/.exec(c)![1]!);
      for (const c of bare) if (!columns.some((col) => col.name === c)) throw new Error(`${record}: unique key column ${c} missing`);
      const name = u.name ?? `${record}_${bare.join("_")}_key`;
      if (name.length > 63) throw new Error(`${record}: unique key name ${name} is longer than Postgres keeps (63): give it a name`);
      if (u.where || bare.some((c, i) => c !== u.columns[i])) uniqueIndexes.push({ name, columns: [...u.columns], where: u.where, why: u.why });
      else uniques.push({ name, columns: [...u.columns], nullsNotDistinct: u.nullsNotDistinct, why: u.why });
    }
    const indexes = foreignKeys
      .filter((fk) => !uniques.some((u) => u.columns.length === 1 && u.columns[0] === fk.column))
      .map((fk) => ({ name: `${record}_${fk.column}_idx`, columns: [fk.column] }));
    for (const c of columns) {
      const d = COLUMN_DEFAULTS[`${record}.${c.name}`];
      if (d) c.defaultSql = d;
    }
    tableChecks.push(...(TABLE_CHECKS[record] ?? []));
    tables.push({ record, name: record, prefix, primaryKey: natural ? [...natural] : ["id"], columns, tableChecks, uniques, uniqueIndexes, foreignKeys, indexes });
  }
  return tables;
}

/** A contract record value (camelCase, Money objects) as one row of its table (snake_case, Money parts). */
export function toRow(table: Table, value: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const c of table.columns) {
    const v = value[c.field];
    if (c.part === "value") {
      row[c.name] = c.kind === "json" && v !== null && v !== undefined ? JSON.stringify(v) : v;
    } else {
      row[c.name] = v === null || v === undefined ? null : (v as Record<string, unknown>)[c.part];
    }
  }
  return row;
}
