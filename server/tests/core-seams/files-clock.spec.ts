/**
 * core-seams-v3 item 3 (SYNC-HR-12): the files port signs a link to a given expiry (getSignedLink) and both signs
 * and checks it on the SERVICE clock, so a link made at 10:00 on the test day works until its expiry on that clock
 * and stops once the clock passes it, whatever the machine's date. Local disk store in a temporary folder; no database.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { buildPorts } from "../../src/ports/build.js";
import { brusselsDate, readEnv } from "../../src/ports/index.js";
import type { Clock, Ports } from "../../src/ports/index.js";

const dir = mkdtempSync(join(tmpdir(), "cs3-files-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function movable(start: string): Clock & { set(now: string): void } {
  let at = start;
  return { now: () => at, today: () => brusselsDate(new Date(at)), set: (n) => void (at = n) };
}

describe("CS3-FILES a signed link on the service clock", () => {
  it("a link to 2026-11-18 10:00 works on the 17th and stops on the 18th at 10:01 of the service clock", async () => {
    const env = readEnv({ TRAMP_FILES_DIR: dir, TRAMP_PUBLIC_URL: "http://127.0.0.1:3210", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
    const clock = movable("2026-11-17T10:00:00+01:00");
    const ports: Ports = { ...buildPorts(env), clock };
    const { app } = await buildApp({ env, ports });
    try {
      await ports.files.put({ key: "exports/ent_cobalt01/export-1.csv", bytes: new TextEncoder().encode("line,1\n"), contentType: "text/csv" });
      const link = await ports.files.getSignedLink({ key: "exports/ent_cobalt01/export-1.csv", expiresAt: "2026-11-18T10:00:00+01:00", fileName: "export-1.csv", contentType: "text/csv" });
      expect(link.expiresAt).toBe("2026-11-18T10:00:00+01:00");
      const path = link.url.replace(/^https?:\/\/[^/]+/, "");
      const early = await app.inject({ method: "GET", url: path });
      expect([early.statusCode, early.body], "before its expiry on the service clock").toEqual([200, "line,1\n"]);
      clock.set("2026-11-18T10:01:00+01:00");
      const late = await app.inject({ method: "GET", url: path });
      expect([late.statusCode, (JSON.parse(late.body) as { error: { code: string } }).error.code], "after it").toEqual([403, "not_allowed"]);
      await expect(ports.files.getSignedLink({ key: "exports/ent_cobalt01/export-1.csv", expiresAt: "2026-11-18T10:00:00+01:00" }), "an expiry already past on the service clock").rejects.toMatchObject({ code: "invalid" });
    } finally {
      await app.close();
    }
  });
});
