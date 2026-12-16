import { describe, expect, it } from "vitest";
import { maskUrl, requestLogSerializers } from "../src/core/log-mask.js";

describe("LOG-MASK the request log never holds a secret token", () => {
  it("LOG-001 an invite link and a profile share keep only the token's last 4 characters", () => {
    expect(maskUrl("/v1/join/inv_9f2c3a7b5d1e4c8a")).toBe("/v1/join/***4c8a");
    expect(maskUrl("/share/psh7a1b2c3d4e5f6a7b8c9d0e")).toBe("/share/***9d0e");
    expect(maskUrl("/v1/join/inv_9f2c3a7b5d1e4c8a?ref=mail")).toBe("/v1/join/***4c8a?ref=mail");
  });
  it("LOG-002 a query value named token, code, secret or key is masked; other values and paths stay", () => {
    expect(maskUrl("/v1/auth/callback?code=abcdef123456&state=xyz")).toBe("/v1/auth/callback?code=***3456&state=xyz");
    expect(maskUrl("/v1/files?signedToken=tok_ABCDEFGH1234&page=2")).toBe("/v1/files?signedToken=***1234&page=2");
    expect(maskUrl("/v1/bills/bill_dt2026118")).toBe("/v1/bills/bill_dt2026118");
    expect(maskUrl("/v1/movements?entityId=ent_aurore01")).toBe("/v1/movements?entityId=ent_aurore01");
  });
  it("LOG-003 the serializer Fastify uses writes the masked address, never the raw one", () => {
    const out = requestLogSerializers.req({ method: "GET", url: "/v1/join/inv_9f2c3a7b5d1e4c8a" });
    expect(out).toEqual({ method: "GET", url: "/v1/join/***4c8a" });
    expect(JSON.stringify(out)).not.toContain("9f2c3a7b5d1e");
  });
});
