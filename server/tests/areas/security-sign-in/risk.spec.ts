/**
 * svc-security-sign-in, rule R11's risk signals after Microsoft `[proposed]`: a country or a network provider none
 * of the person's sign-ins came from asks a second step. Country and network come from the request headers the
 * proxy passes (x-tramp-country, else cf-ipcountry; x-tramp-network), read only with TRAMP_TRUST_PROXY_HEADERS=yes
 * (the harness sets it; the last test turns it off). Each test is shown red by a mutation.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setSignInDeps } from "../../../src/areas/security-sign-in/deps.js";
import { oauthSignIn, tokenOf } from "./flow.js";
import { MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
const from = (deviceToken: string, headers: Record<string, string>) => oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken, headers });

describe.skipIf(!dbTestsRun())("security sign-in: the risk signals of a new country or network", () => {
  beforeAll(async () => {
    rig = await startRig("sso_risk");
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("R11 the first known country opens; a new country (cf-ipcountry) asks a second step; the known one opens again", async () => {
    const home = await from("marc-laptop-1", { "x-tramp-country": "BE", "x-tramp-network": "Prolinea" });
    expect([home.status, tokenOf(home) === null], JSON.stringify(home.json)).toEqual([200, false]);
    const abroad = await from("marc-laptop-2", { "cf-ipcountry": "FR", "x-tramp-network": "Prolinea" });
    expect([abroad.status, tokenOf(abroad), abroad.json["secondStep"]], JSON.stringify(abroad.json)).toEqual([200, null, ["email_code"]]);
    const back = await from("marc-laptop-3", { "x-tramp-country": "BE", "x-tramp-network": "Prolinea" });
    expect([back.status, tokenOf(back) === null]).toEqual([200, false]);
  });

  it("R11 a new network provider in the known country asks a second step", async () => {
    const other = await from("marc-laptop-4", { "x-tramp-country": "BE", "x-tramp-network": "Oriana Belgium" });
    expect([other.status, tokenOf(other), other.json["secondStep"]], JSON.stringify(other.json)).toEqual([200, null, ["email_code"]]);
  });

  it("N6 without TRAMP_TRUST_PROXY_HEADERS=yes the headers are ignored: no signal, and no place written from them", async () => {
    const undo = setSignInDeps({ trustProxyHeaders: () => false });
    try {
      const forged = await from("marc-laptop-5", { "x-tramp-country": "JP", "x-tramp-network": "Forged Net" });
      expect([forged.status, tokenOf(forged) === null], JSON.stringify(forged.json)).toEqual([200, false]);
      const device = createHash("sha256").update("marc-laptop-5").digest("hex");
      const row = await rig.db.pool.query<{ place: string | null; network: string | null }>(`SELECT place, network FROM sign_in WHERE device_hash = $1 AND result = 'ok'`, [device]);
      expect(row.rows[0]).toEqual({ place: null, network: null });
    } finally {
      undo();
    }
  });
});
