import { defineConfig, devices } from "@playwright/test";

/**
 * The frame's own browser checks (src/app/e2e). Headless Chromium only. The journey tests of the screens live in
 * journeys/v2/web and bring their own runner (journeys/v2/run-v2.sh).
 * It starts the dev server itself on TRAMP_WEB_PORT (default 5199, so it never meets a running dev copy).
 */
const port = Number(process.env.TRAMP_WEB_PORT ?? 5199);

export default defineConfig({
  testDir: "src/app/e2e",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: "../_captures/web-frame/playwright",
  use: { baseURL: `http://127.0.0.1:${port}`, headless: true, viewport: { width: 1512, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1512, height: 900 } } }],
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { TRAMP_WEB_PORT: String(port) },
    timeout: 60_000,
  },
});
