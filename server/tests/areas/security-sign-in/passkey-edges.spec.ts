/**
 * svc-security-sign-in, two passkey edges (second read, N2 and N4) on the real service: the options answer has one
 * shape for every email, so it never confirms an account; and answers that carry the SAME sign counter, verified at
 * once, open one session at most (tramp's compare-and-set, which the library's own check cannot give under a race).
 * Each test is shown red by a mutation of its rule; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { passkeyCalls } from "./passkey-calls.js";
import { dbTestsRun } from "./pg.js";
import { softPasskey } from "./soft-passkey.js";
import type { SoftPasskey } from "./soft-passkey.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let key: SoftPasskey;

describe.skipIf(!dbTestsRun())("security sign-in: passkey edges", () => {
  beforeAll(async () => {
    rig = await startRig("sso_passkey_edges");
    const marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    key = softPasskey(RP);
    expect((await passkeyCalls(rig).register(marc, key, "MacBook Touch ID")).status).toBe(201);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("N4 the options answer has one shape for an email with a passkey, one without, and one unknown", async () => {
    const { options } = passkeyCalls(rig);
    const [withKey, without, unknown] = [await options(MARC), await options(CAMILLE), await options("nobody@tramp-sso.example")];
    const seen = (o: typeof withKey) => [o.status, o.shape, o.credentials, o.pendingToken.length, o.challenge.length];
    expect(seen(without)).toEqual(seen(withKey));
    expect(seen(unknown)).toEqual(seen(withKey));
    expect(withKey.credentials).toEqual([]);
    expect([withKey.held, without.held, unknown.held], "only the email with a passkey gets a usable token").toEqual([true, false, false]);
  });

  it("N2 three answers carrying the same sign counter, verified at once, open one session at most", async () => {
    const { options, verify } = passkeyCalls(rig);
    const stored = Number((await rig.db.pool.query<{ counter: string }>(`SELECT counter FROM passkey WHERE credential_id = $1`, [key.credentialId])).rows[0]?.counter);
    const asks = [await options(MARC), await options(MARC), await options(MARC)];
    const answers = await Promise.all(asks.map((o) => verify(o.pendingToken, key.signIn(o.challenge, { counter: stored + 1 }))));
    const opened = answers.filter((a) => tokenOf(a) !== null).length;
    expect([opened, answers.filter((a) => a.status === 403).length], JSON.stringify(answers.map((a) => [a.status, a.code]))).toEqual([1, 2]);
  });
});
