/**
 * core-seams-v3 item 7 (svc-bills-portal "Core seams still open"): an event-log row of a supplier portal call names
 * its actor `supplier_portal` and the portal person (ptp_), once the database's actor_type check allows that value
 * (a schema change: migrations are not this part's). Before it does, the core asks the database and never writes a
 * value its check refuses: the row keeps today's shape. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appendEvent, openDatabase } from "../../src/core/index.js";
import type { CoreDatabase } from "../../src/core/index.js";
import { portalActorExtras } from "../../src/core/event-extended.js";
import { RIG_TIMEOUT_MS, startRig } from "../high-risk/rig.js";
import type { Rig } from "../high-risk/rig.js";

let rig: Rig;
const open: CoreDatabase[] = [];
const db = (): CoreDatabase => {
  const d = openDatabase(rig.env, () => undefined) as CoreDatabase;
  open.push(d);
  return d;
};
beforeAll(async () => {
  rig = await startRig({ name: "cs3-portal-actor", seed: true });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  for (const d of open) await d.close();
  await rig?.close();
});

const row = (extras: object) => ({ organisationId: "org_demogroup", personId: null, action: "createSupplierComment", recordId: "bill_eb5521000", at: "2026-11-17T10:00:00+01:00", extras });

describe("CS3-PORTAL the supplier portal's actor", () => {
  it("at 0004 (check without the value): no portal actor is written, the row is still filed", async () => {
    const first = db();
    expect(await portalActorExtras(first, "ptp_cs00000001")).toEqual({});
    const id = await appendEvent(first, row(await portalActorExtras(first, "ptp_cs00000001")));
    expect(rig.sql(`SELECT actor_type, actor_id FROM event_log WHERE id = '${id}'`)).toEqual([["person", ""]]);
  });

  it("once the check allows supplier_portal: the row names supplier_portal and the portal person", async () => {
    rig.sql(`ALTER TABLE event_log DROP CONSTRAINT event_log_actor_type_check, ADD CONSTRAINT event_log_actor_type_check CHECK (actor_type IN ('person', 'tramp', 'ai', 'scim', 'hr', 'developer_key', 'supplier_portal'))`);
    const fresh = db(); // the core reads the check once per pool
    const extras = await portalActorExtras(fresh, "ptp_cs00000001");
    expect(extras).toEqual({ actorType: "supplier_portal", actorId: "ptp_cs00000001" });
    const id = await appendEvent(fresh, row(extras));
    expect(rig.sql(`SELECT actor_type, actor_id FROM event_log WHERE id = '${id}'`)).toEqual([["supplier_portal", "ptp_cs00000001"]]);
  });
});
