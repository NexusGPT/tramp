import { defineConfig } from "vitest/config";

/**
 * The one test list of the service, additive by construction: every lane adds its own
 * tests/<lane>.spec.ts (or a folder of them); nobody edits a shared test file.
 * The contract's own logic probes (../contracts/tests) run in the same list.
 */
export default defineConfig({
  test: {
    include: ["tests/**/*.spec.ts", "../contracts/tests/**/*.spec.ts"],
    environment: "node",
    testTimeout: 20_000,
    env: { TZ: "Europe/Brussels", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" },
  },
});
