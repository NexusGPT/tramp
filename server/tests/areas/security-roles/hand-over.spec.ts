import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordStepUp } from "../../../src/areas/security-sign-in/step-up.js";
import { openDatabase } from "../../../src/core/database.js";
import type { CoreDatabase } from "../../../src/core/database.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import type { AreaPorts } from "../../../src/ports/v2/index.js";
import { expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, MARC, NO_DB, SOFIA, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * R9: deactivatePeople hands each person's open approval tasks over through the approvals part's optional port
 * (`approvals.handOver`), INSIDE its transaction; here a stand-in hand-over records each call. SEC-17: resetting a
 * person's second step needs this session's fresh step-up first (requireFreshStepUp of svc-security-sign-in).
 */
const T = { timeout: TEST_TIMEOUT_MS };
type HandOver = NonNullable<AreaPorts["approvals"]["handOver"]>;
interface Call { organisationId: string; fromPersonId: string; toPersonId: string | null; txIsAClient: boolean }
let a: RolesRig;
let db: CoreDatabase;
let org = "";
let saved: HandOver | undefined;
const calls: Call[] = [];
let refuse = false;

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("sechandover", ["marc", "sofia"]);
  const opened = openDatabase(a.rig.env, (m) => console.error(m));
  if (opened === null) throw new Error("no database");
  db = opened;
  org = a.rig.sql(`SELECT organisation_id FROM person WHERE id = '${MARC}'`)[0]?.[0] ?? "";
  a.rig.sql(`UPDATE person SET reports_to = '${CAMILLE}' WHERE id = '${SOFIA}'`);
  const port = areaPort("approvals");
  saved = port.handOver;
  port.handOver = async (input) => {
    calls.push({ organisationId: input.organisationId, fromPersonId: input.fromPersonId, toPersonId: input.toPersonId, txIsAClient: typeof (input.tx as { query?: unknown }).query === "function" });
    if (refuse) throw new Error("the stand-in hand-over refuses");
    return { moved: 1 };
  };
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  if (!NO_DB) areaPort("approvals").handOver = saved;
  await db?.close();
  await a?.rig.close();
}, RIG_TIMEOUT_MS);

const status = () => a.rig.sql(`SELECT status FROM person WHERE id = '${SOFIA}'`)[0]?.[0];

describe.skipIf(NO_DB)("deactivate hands approvals over; a second-step reset needs a step-up", () => {
  it("R9 `manager` hands Sofia's tasks to her manager, a person id to that person, each inside the transaction; reactivate hands nothing", T, async () => {
    calls.length = 0;
    await a.ok("marc", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: "manager" });
    expect(calls).toEqual([{ organisationId: org, fromPersonId: SOFIA, toPersonId: CAMILLE, txIsAClient: true }]);
    await a.ok("marc", "POST", "/v1/people/reactivate", { personIds: [SOFIA] });
    expect(calls.length, "reactivating hands nothing over").toBe(1);
    await a.ok("marc", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: MARC });
    expect(calls[1], "a named person").toEqual({ organisationId: org, fromPersonId: SOFIA, toPersonId: MARC, txIsAClient: true });
    await a.ok("marc", "POST", "/v1/people/reactivate", { personIds: [SOFIA] });
  });

  it("R9 a refused hand-over undoes the deactivation: Sofia stays active and keeps her session", T, async () => {
    refuse = true;
    try {
      await a.signInAs("sofia-kept", "sofia@centres-example.test");
      const r = await a.call("marc", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: "manager" });
      expect(r.status, `the deactivation fails with the hand-over: ${r.text.slice(0, 160)}`).toBe(500);
      expect(status(), "Sofia is still active").toBe("active");
      expectStatus(await a.call("sofia-kept", "GET", "/v1/me/security"), 200, "her session was not ended");
    } finally {
      refuse = false;
    }
  });

  it("SEC-17 the second-step reset answers not_allowed without a fresh step-up of this session, and resets after one", T, async () => {
    const tot = "tot_handover000001";
    a.rig.sql(`INSERT INTO authenticator (id, organisation_id, person_id, name, secret_ciphertext, secret_last4, created_at)
      VALUES ('${tot}', '${org}', '${SOFIA}', 'phone', 'sealed-test-value', 'abcd', now())`);
    const refused = await a.call("marc", "POST", `/v1/people/${SOFIA}/second-step/reset`, {});
    expect([refused.status, errorOf(refused).code], refused.text.slice(0, 160)).toEqual([403, "not_allowed"]);
    expect(errorOf(refused).message).toMatch(/step-up needed/);
    expect(a.rig.sql(`SELECT count(*) FROM authenticator WHERE id = '${tot}'`)[0]?.[0], "nothing was reset").toBe("1");
    const where = { ip: "127.0.0.1", device: "test", deviceHash: null };
    await recordStepUp(db, { sessionToken: a.tokens.marc ?? "", organisationId: org, personId: MARC, where, now: a.rig.ports.clock.now() });
    expect(await a.ok("marc", "POST", `/v1/people/${SOFIA}/second-step/reset`, {})).toMatchObject({ personId: SOFIA, authenticators: 1 });
    expect(a.rig.sql(`SELECT count(*) FROM authenticator WHERE id = '${tot}'`)[0]?.[0], "her authenticator is gone").toBe("0");
  });
});
