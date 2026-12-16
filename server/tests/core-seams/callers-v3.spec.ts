/**
 * core-seams-v3 round 2: the callers of round 3's seams switch to them.
 * - svc-mobile-home: GET /v1/todo hands each provider the companies of the entity chip (rowsFor entityIds);
 * - svc-bills-intake: archiving a synced bill queues its reversal with the bill's company (sync.queue entityId);
 * - svc-security-sign-in: the proxy headers follow the SERVICE's setting env.TRAMP_TRUST_PROXY_HEADERS.
 * The archive case needs TRAMP_DATABASE_URL (a scratch database with the demo seed).
 */
import type { FastifyRequest } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestFactsOf } from "../../src/areas/security-sign-in/device.js";
import { homeFromProviders } from "../../src/areas/mobile-home/usecases/home-from-providers.js";
import { startCall } from "../../src/core/context.js";
import { readEnv, registerAreaPort, registerTodoProvider } from "../../src/ports/index.js";
import type { AreaPorts, Ports, Session } from "../../src/ports/index.js";
import { MARC, RIG_TIMEOUT_MS, startRig } from "../high-risk/rig.js";
import type { Rig } from "../high-risk/rig.js";

describe("CS3-CALLERS the callers use the round 3 seams", () => {
  it("svc-mobile-home: each To do provider gets the chip's companies", async () => {
    const asked: Array<readonly string[] | undefined> = [];
    const off = registerTodoProvider("cs3-callers", { rowsFor: async (input) => (asked.push(input.entityIds), []) });
    try {
      const session = { personId: "per_camille1", organisationId: "org_demogroup", entityIds: ["ent_aurore01", "ent_cobalt01"] } as unknown as Session;
      await homeFromProviders(session, ["ent_cobalt01"], "EUR", () => undefined);
    } finally {
      off();
    }
    expect(asked).toEqual([["ent_cobalt01"]]);
  });

  it("svc-security-sign-in: the country header is read when the SERVICE's setting says yes, whatever the process environment holds", () => {
    const saved = process.env["TRAMP_TRUST_PROXY_HEADERS"];
    delete process.env["TRAMP_TRUST_PROXY_HEADERS"];
    try {
      const facts = (setting: "yes" | "no") => {
        const request = { ip: "203.0.113.7", headers: { "x-tramp-country": "be" } } as unknown as FastifyRequest;
        startCall(request, { ctx: { session: null, ports: {} as Ports, env: readEnv({ TRAMP_TRUST_PROXY_HEADERS: setting }) }, db: null, status: null, eventSettled: false });
        return requestFactsOf(request).country;
      };
      expect([facts("yes"), facts("no")]).toEqual(["BE", null]);
    } finally {
      if (saved !== undefined) process.env["TRAMP_TRUST_PROXY_HEADERS"] = saved;
    }
  });
});

describe("CS3-CALLERS archive with the company (database)", () => {
  let rig: Rig;
  beforeAll(async () => {
    rig = await startRig({ name: "cs3-callers", seed: true });
  }, RIG_TIMEOUT_MS);
  afterAll(async () => rig?.close(), RIG_TIMEOUT_MS);

  it("svc-bills-intake: archiving a synced bill queues its reversal with the bill's company", async () => {
    const got: Array<Parameters<AreaPorts["sync"]["queue"]>[0]> = [];
    const off = registerAreaPort("sync", { queue: async (input) => (got.push(input), { syncItemId: "syi_cs3callers01" }) }, { standIn: true });
    try {
      rig.sql(`INSERT INTO sync_item (id, organisation_id, entity_id, subject_type, subject_id, connection_id, operation, state, idempotency_key, accounting_date, amount_cents, amount_currency)
        VALUES ('syi_cs3seeded01', 'org_demogroup', 'ent_aurore01', 'bill', 'bill_dt2026118', 'con_auroremail', 'push', 'synced', 'cs3-callers-1', '2026-11-17', 163346, 'EUR')`);
      const marc = await rig.signIn(MARC);
      const r = await rig.call("POST", "/v1/bills/bill_dt2026118/archive", { token: marc.token, body: { reason: "a duplicate the supplier sent twice" } });
      expect(r.status, r.text.slice(0, 300)).toBe(200);
      expect(got.map((g) => [g.subjectId, g.operation, g.entityId])).toEqual([["bill_dt2026118", "reverse", "ent_aurore01"]]);
    } finally {
      off();
    }
  });
});
