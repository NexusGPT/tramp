// Playwright settings of the version 2 web journeys. Run them through journeys/v2/run-v2.sh, never by hand:
// the script checks the settings, the case list and the safety switches first.
import { defineConfig } from '@playwright/test';
import { join } from 'node:path';

const out = process.env.TRAMP_JOURNEY_OUT ?? join(__dirname, '..', '..', '..', '_captures', 'tests-journeys-web', 'last');
const browserName = (process.env.TRAMP_PW_BROWSER ?? 'chromium') as 'chromium' | 'webkit' | 'firefox';
const wait = Number(process.env.TRAMP_WAIT_MS ?? 10_000);

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  // One database for all cases: one case at a time, in the order of docs/JOURNEYS.md.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: Number(process.env.TRAMP_CASE_TIMEOUT_MS ?? 240_000),
  expect: { timeout: wait },
  outputDir: join(out, 'artifacts'),
  reporter: [['list'], ['json', { outputFile: join(out, 'results.json') }]],
  use: {
    baseURL: process.env.TRAMP_WEB_URL,
    browserName,
    headless: true,
    // The web screens are judged at this size (docs/lane-dag.json, every web screen lane).
    viewport: { width: 1512, height: 900 },
    locale: 'en-GB',
    timezoneId: 'Europe/Brussels',
    actionTimeout: wait,
    navigationTimeout: Math.max(wait, 15_000),
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.TRAMP_PW_EXECUTABLE ? { executablePath: process.env.TRAMP_PW_EXECUTABLE } : {},
  },
});
