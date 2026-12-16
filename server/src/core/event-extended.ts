import type { CoreDatabase } from "./database.js";

/**
 * The extended event_log columns of migration 0004 (security-roles.md section 5; names agreed with schema-seams-v2):
 * who acted (a person, tramp itself, the AI, SCIM, the HR feed, a developer key), for whom, on what, from where,
 * and the record before and after with its secrets masked. A database still at 0003 has none of them: the writer
 * checks once per pool and then writes the version 1 row alone.
 */
export type ActorType = "person" | "tramp" | "ai" | "scim" | "hr" | "developer_key" | "supplier_portal";
export interface EventExtras {
  actorType?: ActorType;
  actorId?: string | null;
  /** dtk_ of the developer token that made the call. */
  tokenId?: string | null;
  actsForId?: string | null;
  kind?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  entityId?: string | null;
  affectedPersonId?: string | null;
  ownItem?: boolean;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  method?: string | null;
}

/** Column of each extra, in insert order. */
export const EXTENDED_COLUMNS = [
  ["actor_type", "actorType"],
  ["actor_id", "actorId"],
  ["token_id", "tokenId"],
  ["acts_for_id", "actsForId"],
  ["kind", "kind"],
  ["subject_type", "subjectType"],
  ["subject_id", "subjectId"],
  ["entity_id", "entityId"],
  ["affected_person_id", "affectedPersonId"],
  ["own_item", "ownItem"],
  ["before", "before"],
  ["after", "after"],
  ["ip", "ip"],
  ["method", "method"],
] as const satisfies ReadonlyArray<readonly [string, keyof EventExtras]>;

/**
 * The key list (letters only, lowercase): a key CONTAINING one of these is a secret (clientSecret, x-api-key,
 * Authorization, set-cookie, accessToken); a key ENDING in a short one too (otp, pin). Any string value starting
 * "Bearer " is a secret whatever its key.
 */
export const SECRET_KEYS = ["authorization", "cookie", "password", "passcode", "secret", "token", "apikey", "privatekey", "credential", "seed"] as const;
const SECRET_SUFFIXES = ["otp", "pin"] as const;
export const MASK = "***";
const isSecretKey = (key: string): boolean => {
  const k = key.toLowerCase().replace(/[^a-z]/g, "");
  return SECRET_KEYS.some((s) => k.includes(s)) || SECRET_SUFFIXES.some((s) => k.endsWith(s));
};
/** A secret as stored: MASK and its last 4 characters (enough to tell two apart), MASK alone when shorter or not text. */
export const maskValue = (v: unknown): string => (typeof v === "string" && v.length > 8 ? `${MASK}${v.slice(-4)}` : MASK);

/** A copy with every value under a secret key, and every "Bearer …" string, masked, at any depth. */
export function maskSecrets(value: unknown): unknown {
  if (typeof value === "string") return /^bearer\s/i.test(value) ? maskValue(value) : value;
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = isSecretKey(k) && v !== null ? maskValue(v) : maskSecrets(v);
  return out;
}

const known = new WeakMap<object, Promise<boolean>>();
/** True when event_log has the 0004 columns; asked once per pool. */
export function hasExtendedColumns(db: CoreDatabase): Promise<boolean> {
  let found = known.get(db.pool);
  if (found === undefined) {
    found = db.pool
      .query<{ n: string }>(`SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'event_log' AND column_name = ANY($1::text[])`, [EXTENDED_COLUMNS.map(([c]) => c)])
      .then((r) => Number(r.rows[0]?.n ?? 0) === EXTENDED_COLUMNS.length);
    known.set(db.pool, found);
  }
  return found;
}

/** The (columns, values) of the extras to insert; before and after go through maskSecrets. */
export function extendedValues(extras: EventExtras): { columns: string[]; values: unknown[] } {
  const columns: string[] = [];
  const values: unknown[] = [];
  for (const [column, key] of EXTENDED_COLUMNS) {
    const v = extras[key];
    if (v === undefined) continue;
    columns.push(`"${column}"`);
    values.push(key === "before" || key === "after" ? (v === null ? null : JSON.stringify(maskSecrets(v))) : v);
  }
  return { columns, values };
}

const portalAllowed = new WeakMap<object, Promise<boolean>>();
/**
 * The actor of a supplier portal write (bill-pay.md portal; core round 3 item 7): `supplier_portal` and the portal
 * person, when the database's actor_type check allows that value (asked once per pool); else nothing, so a database
 * whose check predates it keeps today's row (person null, the portal person in the detail) and never refuses the write.
 */
export async function portalActorExtras(db: CoreDatabase, portalPersonId: string): Promise<EventExtras> {
  let allowed = portalAllowed.get(db.pool);
  if (allowed === undefined) {
    allowed = db.pool
      .query<{ def: string }>(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'event_log_actor_type_check' AND conrelid = to_regclass('event_log')`)
      .then((r) => r.rows.some((x) => x.def.includes("'supplier_portal'")));
    portalAllowed.set(db.pool, allowed);
  }
  return (await allowed) ? { actorType: "supplier_portal", actorId: portalPersonId } : {};
}
