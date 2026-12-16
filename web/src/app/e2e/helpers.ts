import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

/** GET /v1/me answers with the contract's own example for Marc (contracts/examples/getMe.marc.json); no service runs. */
export const marc = readFileSync(fileURLToPath(new URL("../../../../contracts/examples/getMe.marc.json", import.meta.url)), "utf8");

/** Opens the page with a session token, and answers GET /v1/me with `me` (or a 401). */
export async function signedIn(page: Page, me: string | 401 = marc) {
  await page.addInitScript(() => window.localStorage.setItem("tramp.session", "test-token"));
  await page.route("**/v1/me", (route) =>
    me === 401
      ? route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "signed_out", message: "no session" } }) })
      : route.fulfill({ status: 200, contentType: "application/json", body: me }),
  );
}
