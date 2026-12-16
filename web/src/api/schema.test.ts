import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const web = fileURLToPath(new URL("../..", import.meta.url));

describe("the typed request list matches the frozen contract", () => {
  it("regenerating schema.d.ts from contracts/openapi.json gives the committed file", () => {
    const dir = mkdtempSync(join(tmpdir(), "tramp-api-"));
    try {
      const out = join(dir, "schema.d.ts");
      execFileSync("npx", ["openapi-typescript", "../contracts/openapi.json", "-o", out], { cwd: web, stdio: "pipe" });
      const fresh = readFileSync(out, "utf8");
      const committed = readFileSync(join(web, "src/api/schema.d.ts"), "utf8");
      expect(fresh === committed, "src/api/schema.d.ts is stale: run `npm --workspace web run api`").toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
