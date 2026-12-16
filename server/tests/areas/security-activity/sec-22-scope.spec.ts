import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerRolePolicy } from "../../../src/core/access.js";
import { expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { AURORE, DB, DELVAUX, firstId, insertEvent, LUMEN, MARC, SOFIA, startActivityRig } from "./activity-rig.js";
import type { ActivityRig } from "./activity-rig.js";

/**
 * SEC-22 with R1 (a person reads only the entities in their scope) and R16-R17 (secrets masked to their last 4
 * characters, in the answer AND in what a search can find). High-risk. Own rig and own rows.
 *
 * Sofia (member, Lumen only, in the seed) is given `read_activity` by a TEST-ONLY role policy: the real policy is
 * svc-security-roles' (not built yet), and the core asks registered policies first (server/src/core/access.ts).
 */
const T = { timeout: TEST_TIMEOUT_MS };
const SECRET = { apiKey: "sk_live_abcdef123456", next: "sk_live_zzzzzz987654", token: "tok_secretvalue9999" };
/** One value under each key pattern of view.ts SECRET_KEY (secret, token, password, passcode, api_?key, private, otp, code_hash). */
const EVERY_KEY: Record<string, string> = {
  clientSecret: "cs_value_aaaa1111", token: "tk_value_bbbb2222", password: "pw_value_cccc3333", passcode: "pc_value_dddd4444",
  apiKey: "ak_value_eeee5555", privateKey: "pk_value_ffff6666", otp: "ot_value_gggg7777", code_hash: "ch_value_hhhh8888",
};
let a: ActivityRig;
let unregister: () => void = () => undefined;
beforeAll(async () => {
  if (!DB) return;
  a = await startActivityRig("sec22scope", ["marc", "sofia"]);
  unregister = registerRolePolicy({
    name: "test-only: Sofia holds read_activity",
    decide: ({ session, action }) => (session.personId === SOFIA && action === "read_activity" ? "allow" : "abstain"),
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  unregister();
  await a?.rig.close();
}, RIG_TIMEOUT_MS);

describe.skipIf(!DB)("SEC-22 Activity keeps to the reader's scope and masks secrets", () => {
  it("SEC-22 a holder of read_activity limited to Lumen lists Lumen rows only, never an Aurore or an organisation row", T, async () => {
    const lumenBill = firstId(a.rig, `SELECT id FROM bill WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`, "bill");
    insertEvent(a.rig, { id: "evt_lumenrow001", personId: MARC, action: "correctBill", recordId: lumenBill, at: "2026-11-12T09:00:00+01:00" });
    insertEvent(a.rig, { id: "evt_aurorerow01", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-12T09:30:00+01:00" });
    insertEvent(a.rig, { id: "evt_orgrow00001", personId: MARC, action: "updatePerson", recordId: MARC, at: "2026-11-12T10:00:00+01:00" });
    const sofia = (await a.page("sofia", "?pageSize=100")).events;
    expect(sofia.map((e) => e.id), "Sofia sees the Lumen row").toContain("evt_lumenrow001");
    expect(sofia.filter((e) => e.entity?.id !== LUMEN).map((e) => e.id), "and no row of another entity or of the organisation").toEqual([]);
    expect((await a.page("marc", "?pageSize=100")).events.map((e) => e.id), "Marc (whole organisation) sees all three").toEqual(
      expect.arrayContaining(["evt_lumenrow001", "evt_aurorerow01", "evt_orgrow00001"]),
    );
    expectStatus(await a.call("sofia", "GET", "/v1/activity/evt_lumenrow001"), 200, "Sofia opens the Lumen row");
    expectRefused(await a.call("sofia", "GET", "/v1/activity/evt_aurorerow01"), ["not_found"], "Sofia asks for the Aurore row");
    expectRefused(await a.call("sofia", "GET", "/v1/activity/evt_orgrow00001"), ["not_found"], "Sofia asks for the organisation row");
  });

  it("SEC-22 the Lumen-limited reader stays in Lumen when she filters: by Aurore, by kind, by dates, by words, by actor", T, async () => {
    const lumenBill = firstId(a.rig, `SELECT id FROM bill WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`, "bill");
    insertEvent(a.rig, { id: "evt_lumenflt001", personId: MARC, action: "correctBill", recordId: lumenBill, at: "2026-11-15T09:00:00+01:00" });
    insertEvent(a.rig, { id: "evt_auroreflt01", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-15T09:30:00+01:00" });
    expectRefused(await a.call("sofia", "GET", `/v1/activity?entityId=${AURORE}`), ["not_found"], "Sofia filters on Aurore");
    for (const filter of ["?kind=bill.correct_bill", "?from=2026-11-15&to=2026-11-15", "?q=delvaux", `?actor=${MARC}`]) {
      const rows = (await a.page("sofia", filter)).events;
      expect(rows.map((e) => e.id), `Sofia ${filter}: the Lumen row`).toEqual(expect.arrayContaining(filter === "?q=delvaux" ? [] : ["evt_lumenflt001"]));
      expect(rows.filter((e) => e.entity?.id !== LUMEN).map((e) => e.id), `Sofia ${filter}: no Aurore or organisation row`).toEqual([]);
    }
    expect((await a.page("marc", "?from=2026-11-15&to=2026-11-15")).events.map((e) => e.id).sort(), "Marc sees both").toEqual(["evt_auroreflt01", "evt_lumenflt001"]);
  });

  it("SEC-22 secrets in before, after and detail come back as their last 4 characters, and a search never finds them", T, async () => {
    insertEvent(a.rig, {
      id: "evt_secret00001", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-13T09:00:00+01:00",
      detail: { before: { apiKey: SECRET.apiKey, iban: "BE34001994718821" }, after: { apiKey: SECRET.next }, token: SECRET.token, note: "plain note 4471" },
    });
    const one = await a.call("marc", "GET", "/v1/activity/evt_secret00001");
    expectStatus(one, 200, "getActivityEvent");
    expect(one.body).toMatchObject({
      before: { apiKey: "…3456", iban: "BE34001994718821" },
      after: { apiKey: "…7654" },
      detail: { token: "…9999", before: { apiKey: "…3456" }, after: { apiKey: "…7654" }, note: "plain note 4471" },
    });
    for (const s of Object.values(SECRET)) expect(one.text.includes(s.slice(0, 12)), `the answer leaks ${s.slice(0, 8)}…`).toBe(false);
    expect((await a.page("marc", "?q=plain%20note%204471")).events.map((e) => e.id), "q searches the detail").toContain("evt_secret00001");
    for (const q of ["sk_live_abcdef", "tok_secretvalue", "zzzzzz9876"]) {
      expect((await a.page("marc", `?q=${q}`)).events.map((e) => e.id), `q=${q} finds a masked secret`).not.toContain("evt_secret00001");
    }
  });

  it("SEC-22 a value under EVERY secret key pattern comes back as its last 4 characters, and q finds none of them", T, async () => {
    insertEvent(a.rig, { id: "evt_everykey001", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-13T10:00:00+01:00", detail: { after: EVERY_KEY, note: "every key 5521" } });
    const one = await a.call("marc", "GET", "/v1/activity/evt_everykey001");
    expectStatus(one, 200, "getActivityEvent");
    const masked = Object.fromEntries(Object.entries(EVERY_KEY).map(([k, v]) => [k, `…${v.slice(-4)}`]));
    expect(one.body).toMatchObject({ after: masked, detail: { after: masked, note: "every key 5521" } });
    for (const [k, v] of Object.entries(EVERY_KEY)) {
      expect(one.text.includes(v.slice(0, 13)), `the answer leaks the value under ${k}`).toBe(false);
      expect((await a.page("marc", `?q=${v.slice(0, 13)}`)).events.map((e) => e.id), `q finds the value under ${k}`).not.toContain("evt_everykey001");
    }
    expect((await a.page("marc", "?q=every%20key%205521")).events.map((e) => e.id), "q searches this detail").toContain("evt_everykey001");
  });
});
