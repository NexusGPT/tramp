import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { signedIn } from "./helpers";

/**
 * The frame's menu on the real dev server (headless Chromium). A probe screen folder is written into web/src/routes
 * during the run and removed after it: the frame is never edited.
 */
const routesDir = fileURLToPath(new URL("../../routes/", import.meta.url));
const probeDir = `${routesDir}zz-frame-probe`;

const PROBE = `import { defineRoute } from "../../app/route-contract";

export default defineRoute({
  path: "/frame-probe",
  menu: { label: "Frame probe", icon: "home", order: 15 },
  screen: async () => ({ default: () => <h1>Frame probe page</h1> }),
});
`;

test.describe.configure({ mode: "serial" });

test.afterAll(() => rmSync(probeDir, { recursive: true, force: true }));

test("with no screen folder the frame runs and says so", async ({ page }) => {
  rmSync(probeDir, { recursive: true, force: true });
  await signedIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "No screen yet" })).toBeVisible();
  await expect(page.getByText("Marc Dumont-Vanderstraeten")).toBeVisible();
});

test("a new screen folder appears in the menu with no edit to the frame", async ({ page }) => {
  mkdirSync(probeDir, { recursive: true });
  writeFileSync(`${probeDir}/route.tsx`, PROBE);
  await signedIn(page);
  const line = page.getByRole("navigation", { name: "Main menu" }).getByRole("link", { name: "Frame probe" });
  // Vite sees a new route file on its own clock; under a loaded machine that took over 15 s once. Reload until the menu shows it.
  await expect(async () => {
    await page.goto("/");
    await expect(line).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
  await expect(page).toHaveURL(/\/frame-probe$/);
  await expect(page.getByRole("heading", { name: "Frame probe page" })).toBeVisible();
  await expect(line).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle("Frame probe · tramp");
});

test("the side menu folds to its icons and opens again", async ({ page }) => {
  await signedIn(page);
  await page.goto("/frame-probe");
  const side = page.locator("aside.fr-side");
  await expect(side).toHaveAttribute("data-folded", "false");
  expect((await side.boundingBox())?.width).toBe(232);
  await page.getByRole("button", { name: "Fold the menu" }).click();
  await expect(side).toHaveAttribute("data-folded", "true");
  expect((await side.boundingBox())?.width).toBe(72);
  await expect(page.getByRole("link", { name: "Frame probe" })).toBeVisible();
  await page.reload();
  await expect(side).toHaveAttribute("data-folded", "true");
  await page.getByRole("button", { name: "Open the menu" }).click();
  await expect(side).toHaveAttribute("data-folded", "false");
});

test("the company pill lists all companies and one at a time", async ({ page }) => {
  await signedIn(page);
  await page.goto("/frame-probe");
  await page.getByRole("button", { name: "All centres" }).click();
  const list = page.getByRole("menu", { name: "Centres" });
  await expect(list.getByRole("menuitemradio")).toHaveText(["All centres", "Centre Aurore", "Centre Lumen", "Centre Cobalt"]);
  await list.getByRole("menuitemradio", { name: "Centre Lumen" }).click();
  await expect(page.getByRole("button", { name: "Centre Lumen" })).toBeVisible();
  await expect(list).toBeHidden();
});

test("the company list closes on Escape and on a click outside", async ({ page }) => {
  await signedIn(page);
  await page.goto("/frame-probe");
  const pill = page.getByRole("button", { name: "All centres" });
  const list = page.getByRole("menu", { name: "Centres" });
  await pill.click();
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await pill.click();
  await page.getByRole("heading", { name: "Frame probe page" }).click();
  await expect(list).toBeHidden();
  await expect(pill).toHaveAttribute("aria-expanded", "false");
});
