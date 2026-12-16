import type { Session } from "../ports/context.js";
import type { CoreDatabase } from "./database.js";
import { newId } from "./ids.js";
import { extendedValues, hasExtendedColumns, type EventExtras } from "./event-extended.js";

/**
 * Which record each WRITE names in its event-log row (docs/CONTRACT.md "## Stores and columns", event_log:
 * "one row per write, naming person, action (the operationId), record"). A write = every route of the table
 * whose method is not GET. TOTAL: server-core.spec.ts fails on a write route missing here.
 * - param / body: that input; response: a dotted path into the success answer;
 * - session_person / session_organisation: the caller themself or their organisation;
 * - none: the write has no organisation to file it under (the reason is the value).
 */
export type RecordSource =
  | { from: "param" | "body" | "response"; path: string }
  | { from: "session_person" }
  | { from: "session_organisation" }
  | { from: "none"; why: string };

export const WRITE_RECORDS: Record<string, RecordSource> = {
  requestCode: { from: "none", why: "an open route that only sends a code; the email may belong to no organisation, and saying so would list accounts" },
  putFile: { from: "none", why: "an open route that stores the bytes of a signed upload; the upload's own finish (finishUpload) is the logged write" },
  openSession: { from: "response", path: "me.person.id" },
  signOut: { from: "session_person" },
  createOrganisation: { from: "response", path: "me.organisation.id" },
  updateOrganisation: { from: "session_organisation" },
  addEntity: { from: "response", path: "entity.id" },
  addDocument: { from: "param", path: "movementId" },
  matchMovement: { from: "param", path: "movementId" },
  setReason: { from: "param", path: "movementId" },
  decideReason: { from: "param", path: "movementId" },
  confirmPair: { from: "param", path: "pairId" },
  rejectPair: { from: "param", path: "pairId" },
  draftRequest: { from: "body", path: "movementId" },
  sendRequest: { from: "response", path: "request.id" },
  decideDuplicate: { from: "param", path: "duplicateId" },
  addBill: { from: "response", path: "billId" },
  correctBill: { from: "param", path: "billId" },
  submitBill: { from: "param", path: "billId" },
  approveBill: { from: "param", path: "billId" },
  rejectBill: { from: "param", path: "billId" },
  createPaymentOrder: { from: "param", path: "billId" },
  updateRules: { from: "param", path: "entityId" },
  invitePerson: { from: "response", path: "person.id" },
  removePerson: { from: "param", path: "personId" },
  startConnection: { from: "response", path: "connection.id" },
  renewConnection: { from: "param", path: "connectionId" },
  registerDevice: { from: "session_person" },
};

function at(value: unknown, path: string): string | null {
  let cur: unknown = value;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" && cur.length > 0 ? cur : null;
}

export interface WriteFacts {
  operationId: string;
  session: Session | null;
  params: unknown;
  body: unknown;
  response: unknown;
}

/** The (organisation, person, record) of one successful write, or why it has no row. */
export function eventOf(w: WriteFacts): { organisationId: string; personId: string | null; recordId: string } | { skip: string } {
  const source = WRITE_RECORDS[w.operationId];
  if (source === undefined) return { skip: `write ${w.operationId} has no WRITE_RECORDS entry (server/src/core/event-log.ts)` };
  if (source.from === "none") return { skip: source.why };
  const organisationId = w.session?.organisationId ?? at(w.response, "me.organisation.id");
  const personId = w.session?.personId ?? at(w.response, "me.person.id");
  let recordId: string | null;
  if (source.from === "session_person") recordId = personId;
  else if (source.from === "session_organisation") recordId = organisationId;
  else recordId = at(source.from === "param" ? w.params : source.from === "body" ? w.body : w.response, source.path);
  if (organisationId === null) return { skip: `write ${w.operationId} answered without an organisation to file it under` };
  if (recordId === null) return { skip: `write ${w.operationId}: no record id at ${source.from} ${JSON.stringify(source)}` };
  return { organisationId, personId, recordId };
}

/** Appends ONE event-log row. `at` is the service clock's instant (Europe/Brussels, TRAMP_TODAY honoured). */
export async function appendEvent(
  db: CoreDatabase,
  row: { organisationId: string; personId: string | null; action: string; recordId: string; at: string; detail?: Record<string, string | number | boolean | null>; extras?: EventExtras },
): Promise<string> {
  const id = newId("event_log");
  const base = [id, row.organisationId, row.personId, row.action, row.recordId, row.at, JSON.stringify(row.detail ?? {})];
  // the 0004 columns (event-extended.ts) only when the caller gives them and the database has them
  const ext = row.extras !== undefined && (await hasExtendedColumns(db)) ? extendedValues(row.extras) : { columns: [], values: [] };
  const columns = ["id", "organisation_id", "person_id", "action", "record_id", "at", "detail", ...ext.columns];
  await db.pool.query(`INSERT INTO event_log (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, [...base, ...ext.values]);
  return id;
}
