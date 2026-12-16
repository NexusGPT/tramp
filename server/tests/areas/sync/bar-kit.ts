import { expect } from "vitest";
import { freshEmail } from "../../high-risk/rig.js";
import type { Answer } from "../../high-risk/rig.js";
import { AF_LEDGER, AURORE, COBALT, LUMEN, MV_GARAGE, ORG, PER, callOp, errorCode, expectStatus, laneId, seedCoding, seedLedgerField, seedOdooConnection, seedStore, seedSyncItem, seedV2 } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";

/**
 * The records of the bar tests (batch C round 2): one of each kind of this part in organisation A (the demo group) and
 * in organisation B (a second group signed up in the test), so a call can name B's ids in its path and its body.
 */
export interface Org {
  org: string;
  entity: string;
  connection: string;
  item: string;
  run: string;
  export: string;
  layout: string;
  job: string;
  rule: string;
  option: string;
  field: string;
}

/** Every table this part writes, and the event log: a fingerprint that changes with any write anywhere. */
const TABLES = ["sync_item", "sync_run", "sync_setting", "export_file", "export_layout", "sftp_job", "field_map", "field_filter", "connection", "coding", "field_option", "accounting_field", "supplier_change", "event_log"];
export function fingerprint(rig: Rig, opts: { events?: boolean } = {}): string {
  // The event log records each 2xx call (the core's step): a replay that changes nothing still files its call row.
  return TABLES.filter((t) => opts.events !== false || t !== "event_log").map((t) => rig.sql(`SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') FROM ${t} x`)[0]?.[0]).join(" ");
}

/** A refusal with this exact status and code, checked BEFORE the body; never a 500. */
export function expectCode(a: Answer, status: number, code: string, what: string): void {
  expect(a.status, `${what}: expected ${status} ${code}, answered ${a.status} ${a.text.slice(0, 240)}`).toBe(status);
  expect(errorCode(a), `${what}: the code`).toBe(code);
}

function seedKinds(rig: Rig, n: number, org: string, entity: string, connection: string, movement: string, person: string, field: string): Omit<Org, "org" | "entity" | "connection"> {
  const item = seedSyncItem(rig, { n, organisationId: org, entityId: entity, subjectId: movement, connectionId: connection, state: "failed", cents: 4500 });
  const run = laneId("syr", n);
  seedV2(rig, "sync_run", { id: run, organisationId: org, connectionId: connection, entityIds: [entity], trigger: "button", startedBy: null, startedAt: "2026-11-17T10:00:00+01:00", finishedAt: "2026-11-17T10:01:00+01:00", syncedCount: 0, failedCount: 1, skippedCount: 0 });
  const exp = laneId("exf", n);
  seedStore(rig, "export_file", { id: exp, organisationId: org, entityId: entity, connectionId: connection, layoutId: null, subjectKind: "bank_movement", itemIds: [movement], fileKey: `${entity}/exports/${exp}.csv`, choice: "mark_as_synced", state: "exported", createdBy: person, createdAt: "2026-11-03T10:00:00+01:00" });
  const layout = laneId("xly", n);
  seedStore(rig, "export_layout", { id: layout, organisationId: org, entityId: entity, name: "Layout", subjectKind: "bank_movement", columns: [{ name: "Date", content: "date", fixedValue: null, shown: true, order: 1 }], refundsNegative: false, preset: null });
  const job = laneId("sftp", n);
  seedStore(rig, "sftp_job", { id: job, organisationId: org, entityId: entity, connectionId: connection, direction: "export", kind: "bank_movement", layoutId: null, folder: "/out", schedule: "daily", lastRunAt: null, lastResult: null });
  const rule = laneId("aff", n);
  seedStore(rig, "field_filter", { id: rule, organisationId: org, targetFieldId: field, orderedSteps: "[]", includeNone: "false", state: "published" });
  return { item, run, export: exp, layout, job, rule, option: "", field: "" };
}

/** Organisation A (the demo group, Aurore) and organisation B (signed up here), each with one record of every kind. */
export async function twoOrganisations(rig: Rig): Promise<{ a: Org; b: Org; bOwner: SignedIn }> {
  seedLedgerField(rig);
  const conA = seedOdooConnection(rig, 1, AURORE, "1");
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const a = { org: ORG, entity: AURORE, connection: conA, ...seedKinds(rig, 1, ORG, AURORE, conA, MV_GARAGE, PER.marc, AF_LEDGER), option: laneId("afo", 6120), field: AF_LEDGER };
  const bOwner = await rig.signUp({ email: freshEmail("syncbar"), personName: "Other Owner", organisationName: "Other Group", firstEntityName: "Other Centre" });
  const orgB = bOwner.me.organisation.id;
  const entB = bOwner.me.entitiesInScope[0]!.id;
  const conB = laneId("con", 9);
  seedStore(rig, "connection", { id: conB, organisationId: orgB, entityId: entB, kind: "accounting", provider: "odoo", state: "linked", accessEndsOn: null, lastReadAt: null, label: "Odoo B", remoteCompanyId: "9", baseUrl: "http://127.0.0.1:9/odoo-b", isActive: true });
  const mvB = laneId("mv", 9);
  seedStore(rig, "movement", { id: mvB, entityId: entB, bankAccountIban: "BE00 0000 0000 0009", date: "2026-11-10", time: null, direction: "out", amount: { cents: 9900, currency: "EUR" }, counterparty: "Other Supplier", counterpartyIban: null, reference: null, bankId: "TMB-B-9" });
  const fieldB = laneId("af", 9);
  seedV2(rig, "accounting_field", { id: fieldB, organisationId: orgB, entityId: null, kind: "ledger_account", origin: "accounting_software", externalRef: "odoo:account", name: "Ledger", displayName: "Ledger", helperText: null, type: "single_select", state: "active", aiEligible: true, position: 1, guidance: null, defaultOptionId: null, splittable: true, appears: null, lockedUntilFieldId: null });
  const optionB = laneId("afo", 9);
  seedV2(rig, "field_option", { id: optionB, organisationId: orgB, fieldId: fieldB, code: "6000", name: "6000 B", description: null, visible: true, externalRef: "odoo:6000", entityIds: [] });
  const b = { org: orgB, entity: entB, connection: conB, ...seedKinds(rig, 2, orgB, entB, conB, mvB, bOwner.personId, fieldB), option: optionB, field: fieldB };
  return { a, b, bOwner };
}

/**
 * A developer token of `owner` with these scopes (the books kit's devToken sends reach "private", which the developer
 * contract refuses: it takes organisation or person; handed back to tests-money-books).
 */
export async function devKey(rig: Rig, owner: SignedIn, scopes: readonly string[]): Promise<SignedIn> {
  const app = await callOp(rig, "createDevApp", { who: owner, body: { name: "Sync bar tests", reach: "organisation", grantTypes: ["client_credentials"], scopes, redirectUris: [], termsAccepted: true } });
  expectStatus(app, 201, "createDevApp");
  const b = app.body as { clientId?: string; clientSecret?: string; id?: string };
  const token = await callOp(rig, "createToken", { body: { grant_type: "client_credentials", client_id: b.clientId ?? b.id, client_secret: b.clientSecret, scope: scopes.join(" ") } });
  expectStatus(token, 201, "createToken");
  const access = (token.body as { access_token?: string }).access_token;
  expect(access, "the token answer carries access_token").toBeTruthy();
  return { token: access!, personId: owner.personId, me: owner.me };
}

/**
 * A version 2 role of security-roles.md (merged on master): the built-in roles are written for the organisation (its
 * own GET /v1/roles does it), then the person gets a base role and, optionally, an add-on scoped to some companies.
 */
export async function giveRoles(rig: Rig, lead: SignedIn, personId: string, base: string, addOn: { key: string; entityIds: string[] } | null): Promise<void> {
  expectStatus(await rig.call("GET", "/v1/roles", { token: lead.token }), 200, "the built-in roles exist");
  const idOf = (key: string) => rig.sql(`SELECT id FROM role WHERE organisation_id = '${ORG}' AND built_in = '${key}'`)[0]?.[0];
  expect(idOf(base), `built-in role ${base}`).toBeTruthy();
  rig.sql(`UPDATE person SET base_role_id = '${idOf(base)}' WHERE id = '${personId}'`);
  if (addOn) rig.sql(`INSERT INTO person_role (organisation_id, person_id, role_id, entity_ids) VALUES ('${ORG}', '${personId}', '${idOf(addOn.key)}', ARRAY['${addOn.entityIds.join("','")}'])`);
}

export { AURORE, COBALT, LUMEN, MV_GARAGE };
