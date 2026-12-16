/**
 * svc-security-sign-in, N6 with the REAL setting check (server/src/areas/security-sign-in/deps.ts
 * trustProxyHeaders, not a test stand-in): the country and network headers are read only when
 * TRAMP_TRUST_PROXY_HEADERS is exactly "yes"; unset or any other value, they are ignored. No database: this file
 * never loads the harness, so the sign-in dependencies are the real ones. Shown red by a mutation of the check.
 */
import { afterEach, describe, expect, it } from "vitest";
import { requestFactsOf } from "../../../src/areas/security-sign-in/device.js";

const saved = process.env["TRAMP_TRUST_PROXY_HEADERS"];
const request = { ip: "203.0.113.7", headers: { "x-tramp-country": "be", "x-tramp-network": "Prolinea", "user-agent": "Mozilla/5.0 (Macintosh) Chrome/131.0 Safari/537.36" } };
const setting = (value: string | undefined) => {
  if (value === undefined) delete process.env["TRAMP_TRUST_PROXY_HEADERS"];
  else process.env["TRAMP_TRUST_PROXY_HEADERS"] = value;
};

describe("security sign-in: the proxy headers follow TRAMP_TRUST_PROXY_HEADERS", () => {
  afterEach(() => setting(saved));

  it("N6 with TRAMP_TRUST_PROXY_HEADERS unset, the country and network headers are ignored", () => {
    setting(undefined);
    expect(requestFactsOf(request)).toMatchObject({ ip: "203.0.113.7", country: null, network: null });
  });

  it("N6 with TRAMP_TRUST_PROXY_HEADERS=yes they are read", () => {
    setting("yes");
    expect(requestFactsOf(request)).toMatchObject({ country: "BE", network: "Prolinea" });
  });

  it("N6 any other value (no, true, 1, YES) is not yes: ignored", () => {
    for (const value of ["no", "true", "1", "YES"]) {
      setting(value);
      expect(requestFactsOf(request), value).toMatchObject({ country: null, network: null });
    }
  });
});
