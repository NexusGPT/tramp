import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, freshEmail } from "../../high-risk/rig.js";
import { managesPerson } from "../../../src/areas/security-roles/index.js";
import { runInvites } from "../../../src/areas/security-roles/jobs.js";
import { openDatabase } from "../../../src/core/database.js";
import type { JobContext } from "../../../src/jobs/context.js";
import { AURORE, CAMILLE, NO_DB, MARC, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * security-roles.md section 3, people (SEC-33, SEC-34, SEC-41, SEC-47), on the real service, the demo seed and the
 * real person columns of migration 0004. High-risk: who sees whose data and who may still act.
 */
const T = { timeout: TEST_TIMEOUT_MS };
interface Person { id: string; name: string; state: string; label: string | null; reportsTo: string | null; baseRole: { builtIn: string | null } | null }
let a: RolesRig;
let pool: pg.Pool;
let org = "";

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secpeople", ["marc", "camille"]);
  pool = new pg.Pool({ connectionString: a.rig.dbUrl ?? "", max: 2 });
  org = a.rig.sql(`SELECT organisation_id FROM person WHERE id = '${MARC}'`)[0]?.[0] ?? "";
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await pool?.end();
  await a?.rig.close();
}, RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("People on the real service and the demo seed", () => {
  it("SEC-33 People lists Nadia Peeters with the 'external · Fiduciaire Meuse' label", T, async () => {
    const body = { people: [{ name: "Nadia Peeters", email: freshEmail("nadia"), preset: "external_firm", externalFirm: "Fiduciaire Meuse" }] };
    const nadia = (await a.ok<{ people: Person[] }>("marc", "POST", "/v1/people/bulk", body, 201)).people[0];
    expect(nadia).toMatchObject({ name: "Nadia Peeters", state: "invited", label: "external · Fiduciaire Meuse", baseRole: { builtIn: "accountant" } });
    const listed = (await a.ok<{ people: Person[] }>("marc", "GET", `/v1/entities/${AURORE}/people`)).people;
    expect(listed.find((p) => p.name === "Nadia Peeters")?.label, "People of Aurore shows her firm").toBe("external · Fiduciaire Meuse");
    expect(listed.find((p) => p.id === CAMILLE)?.label, "a person of the organisation carries no label").toBeNull();
    expectRefused(await a.call("marc", "POST", "/v1/people/bulk", { people: [{ name: "No Firm", email: freshEmail("nofirm"), preset: "external_firm" }] }), ["invalid"], "the preset needs the firm");
  });

  it("SEC-34 Camille sees Sophie's expense (she manages her); setting Camille's manager to Sophie is refused as a loop", T, async () => {
    const sophie = (await a.ok<{ people: Person[] }>("marc", "POST", "/v1/people/bulk", { people: [{ name: "Sophie Lambert", email: freshEmail("sophie"), entityIds: [AURORE] }] }, 201)).people[0]?.id ?? "";
    expect((await a.ok<Person>("marc", "PATCH", `/v1/people/${sophie}`, { reportsTo: CAMILLE })).reportsTo).toBe(CAMILLE);
    expect(await managesPerson(pool, org, CAMILLE, sophie), "Camille is in Sophie's manager line (what the expenses part reads)").toBe(true);
    expect(await managesPerson(pool, org, sophie, CAMILLE), "and not the other way round").toBe(false);
    expect(await managesPerson(pool, org, MARC, sophie), "Marc is not in her line").toBe(false);
    const loop = await a.call("marc", "PATCH", `/v1/people/${CAMILLE}`, { reportsTo: sophie });
    expectRefused(loop, ["invalid"], "Camille reports to Sophie, who reports to Camille");
    expect(errorOf(loop).message).toMatch(/loop/);
    expect(a.rig.sql(`SELECT reports_to FROM person WHERE id = '${CAMILLE}'`)[0]?.[0] ?? "", "nothing was written").toBe("");
    expectRefused(await a.call("marc", "PATCH", `/v1/people/${CAMILLE}`, { reportsTo: CAMILLE }), ["invalid"], "her own manager");
    expect((await a.ok<Person>("marc", "PATCH", `/v1/people/${CAMILLE}`, { reportsTo: MARC })).reportsTo, "a line without a loop is kept").toBe(MARC);
  });

  it("SEC-41 an email already in the organisation answers conflict, and nothing of the list is written", T, async () => {
    const fresh = freshEmail("fresh");
    for (const email of ["camille@centres-example.test", "CAMILLE@Centres-Example.test"]) {
      const a1 = await a.call("marc", "POST", "/v1/people/bulk", { people: [{ name: "New One", email: fresh }, { name: "Camille again", email }] });
      expectRefused(a1, ["conflict"], `inviting ${email}`);
    }
    expect(a.rig.sql(`SELECT count(*) FROM person WHERE email = '${fresh}'`)[0]?.[0], "the list is all or nothing").toBe("0");
    expectStatus(await a.call("marc", "POST", "/v1/people/bulk", { people: [{ name: "New One", email: fresh }] }), 201, "the fresh email alone");
    expectRefused(await a.call("marc", "POST", "/v1/people/bulk", { people: [{ name: "New One", email: fresh }] }), ["conflict"], "the same email a second time");
  });

  it("R8 a scheduled invite leaves on its day (the daily job), and an invite past its expiry becomes invite_expired", T, async () => {
    const draft = (await a.ok<{ people: Person[] }>("marc", "POST", "/v1/people/bulk", { people: [{ name: "Dora Later", email: freshEmail("dora"), draft: true }] }, 201)).people[0]?.id ?? "";
    expectRefused(await a.call("marc", "POST", `/v1/people/${draft}/invite`, { action: "schedule", on: "2026-11-17" }), ["invalid"], "a date that is not after today");
    expect((await a.ok<{ inviteScheduledOn: string; state: string }>("marc", "POST", `/v1/people/${draft}/invite`, { action: "schedule", on: "2026-11-20" }))).toMatchObject({ inviteScheduledOn: "2026-11-20", state: "draft" });
    const db = openDatabase(a.rig.env, (m) => console.error(m));
    if (db === null) throw new Error("no database");
    const mails = () => Number(a.rig.sql(`SELECT count(*) FROM verification`)[0]?.[0]);
    try {
      const before = mails();
      const ctx: JobContext = { db, ports: a.rig.ports, log: () => undefined };
      expect(await runInvites(ctx, { today: "2026-11-19", now: "2026-11-19T07:00:00+01:00" })).toMatchObject({ sent: 0 });
      expect(a.rig.sql(`SELECT status FROM person WHERE id = '${draft}'`)[0]?.[0], "the day before: still a draft").toBe("draft");
      expect(await runInvites(ctx, { today: "2026-11-20", now: "2026-11-20T07:00:00+01:00" })).toMatchObject({ sent: 1 });
      expect(a.rig.sql(`SELECT status, invite_scheduled_on IS NULL FROM person WHERE id = '${draft}'`)[0], "on the day: invited, the date cleared").toEqual(["invited", "t"]);
      expect(mails(), "one invite mail (a sign-in code) left").toBe(before + 1);
      // Sent 2026-11-20 07:00: it expires 14 days on, 2026-12-04 07:00 (INVITE_EXPIRY_DAYS).
      await runInvites(ctx, { today: "2026-12-04", now: "2026-12-04T06:59:00+01:00" });
      expect(a.rig.sql(`SELECT status FROM person WHERE id = '${draft}'`)[0]?.[0], "day 14, a minute before: still invited").toBe("invited");
      const r = await runInvites(ctx, { today: "2026-12-04", now: "2026-12-04T07:01:00+01:00" });
      expect(r.expired, "day 14, a minute after: expired").toBeGreaterThan(0);
      expect(a.rig.sql(`SELECT status FROM person WHERE id = '${draft}'`)[0]?.[0]).toBe("invite_expired");
    } finally {
      await db.close();
    }
  });
});
