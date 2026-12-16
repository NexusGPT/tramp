/**
 * core-seams-v2: what the core stores beside a write: the masked before and after of an event row (CS-MASK) and the
 * sha256 of an added document (CS-HASH). On a database at 0003 plus the 0004 columns. Needs TRAMP_DATABASE_URL.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type CoreDatabase } from "../../src/core/database.js";
import { appendEvent } from "../../src/core/event-log.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, fixtureFile, lit, money, readValues } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
const GN = "mv_gn20261017";
let c: CoreRig;
let db: CoreDatabase;
beforeAll(async () => {
  c = await startCoreRig("csrecords", { fixtures: { cs1: readValues({ total: money(173140) }) } });
  const opened = openDatabase(c.rig.env, () => undefined);
  if (opened === null) throw new Error("no database: set TRAMP_DATABASE_URL");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await c?.close();
});

describe("CS-MASK appendEvent writes before and after with every secret masked to its last 4 characters", () => {
  it("authorization (any scheme), cookie, api_key and any 'Bearer ' value keep only their last 4 characters, in before AND after", T, async () => {
    const id = await appendEvent(db, {
      organisationId: c.camille.organisationId, personId: c.camille.personId, action: "updateExportTarget", recordId: "etg_0123456789", at: "2026-11-17T10:00:00+01:00",
      extras: { actorType: "person", before: { authorization: "Basic abcdefgh1234", name: "Nightly" }, after: { cookie: "sid=zzzzzzzz9876", note: "Bearer qqqqqqqq5555", nested: { api_key: "k_live_secret_7777" } } },
    });
    const [row] = c.rig.sql(`SELECT "before"::text, "after"::text FROM event_log WHERE id = ${lit(id)}`);
    const [before, after] = (row ?? []).map((t) => JSON.parse(t) as unknown);
    expect(before).toEqual({ authorization: "***1234", name: "Nightly" });
    expect(after).toEqual({ cookie: "***9876", note: "***5555", nested: { api_key: "***7777" } });
    for (const secret of ["abcdefgh", "zzzzzzzz", "qqqqqqqq", "k_live"]) expect(row?.join(" "), `${secret} is stored`).not.toContain(secret);
  });
});

describe("CS-HASH addDocument stores the sha256 of the file's bytes (intake CS-1)", () => {
  it("the document row carries the hex sha256 of the decoded bytes", T, async () => {
    const file = fixtureFile("cs1");
    const added = await c.rig.call("POST", `/v1/movements/${GN}/documents`, { token: c.camille.token, body: { source: "photo", file } });
    expect(added.status).toBe(201);
    const id = (added.body as { document: { id: string } }).document.id;
    expect(c.rig.sql(`SELECT sha256 FROM document WHERE id = ${lit(id)}`)).toEqual([[createHash("sha256").update(Buffer.from(file.contentBase64, "base64")).digest("hex")]]);
  });
});
