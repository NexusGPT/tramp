import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { marc, signedIn } from "./helpers";

/** The frame's session handling on the real dev server: a failed profile, no session, a session the service forgot.
 *  Its own probe screen folder is written for the run and removed after it. */
const probeDir = fileURLToPath(new URL("../../routes/zz-session-probe", import.meta.url));

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  mkdirSync(probeDir, { recursive: true });
  writeFileSync(
    `${probeDir}/route.tsx`,
    `import { defineRoute } from "../../app/route-contract";\nexport default defineRoute({ path: "/frame-probe", menu: { label: "Frame probe", icon: "home", order: 15 }, screen: async () => ({ default: () => <h1>Frame probe page</h1> }) });\n`,
  );
});

test.afterAll(() => rmSync(probeDir, { recursive: true, force: true }));

test("a profile that fails to load says so and loads on Retry", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("tramp.session", "test-token"));
  let fail = true;
  await page.route("**/v1/me", (route) =>
    fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "down" } }) }) : route.fulfill({ status: 200, contentType: "application/json", body: marc }),
  );
  await page.goto("/frame-probe");
  await expect(page.getByText("Your profile did not load")).toBeVisible({ timeout: 15_000 });
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Marc Dumont-Vanderstraeten")).toBeVisible();
});

test("no session sends the person to sign-in", async ({ page }) => {
  await page.goto("/frame-probe");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fframe-probe$/);
});

test("a session the service no longer knows is forgotten", async ({ page }) => {
  await signedIn(page, 401);
  await page.goto("/frame-probe");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fframe-probe$/);
  expect(await page.evaluate(() => window.localStorage.getItem("tramp.session"))).toBeNull();
});
