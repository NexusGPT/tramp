import type { BankPort, ServerEnv } from "../../ports/index.js";
import { ApiFailure, hasNexus } from "../../ports/index.js";
import { createFakeBank } from "./fake.js";
import { createMybanxDirectBank } from "./mybanx-direct.js";
import { createNexusBank } from "./nexus-bank.js";

export { createFakeBank, isFakeBank } from "./fake.js";
export type { FakeBank, FakeBankOptions, FakePaymentRequest } from "./fake.js";
export { FAKE_AURORE_IBAN, FAKE_BALANCES, FAKE_FEED } from "./fake-feed.js";
export { createNexusBank, MYBANX_ACTIONS } from "./nexus-bank.js";
export type { NexusBank, NexusBankConfig } from "./nexus-bank.js";
export { MYBANX_BASE_URL, MYBANX_KEY_FILES, createMybanxDirectBank } from "./mybanx-direct.js";
export type { MybanxDirectConfig } from "./mybanx-direct.js";

/** The platform's public address when NEXUS_BASE_URL is not set (CLAUDE.md "## Environment + CLI"). */
const NEXUS_DEFAULT_BASE_URL = "https://api.nexusgpt.io";

/**
 * The bank port of this copy, chosen from the settings (TRAMP_BANK_MODE, default 'fake'). It never calls
 * anything at boot: the Nexus route calls MyBanx only when a use case or a job asks.
 * Keys: nexus mode reads only NEXUS_API_KEY (MyBanx's keys stay in the platform's credential); mybanx mode reads
 * MyBanx's read-only key files from TRAMP_MYBANX_KEYS_DIR at each sign-in, and refuses every payment.
 */
export function createBankPort(env: ServerEnv): BankPort {
  if (env.TRAMP_BANK_MODE === "fake") return createFakeBank();
  if (env.TRAMP_BANK_MODE === "mybanx") return createMybanxDirectBank({ keysDir: env.TRAMP_MYBANX_KEYS_DIR });
  if (!hasNexus(env) || env.NEXUS_API_KEY === undefined) {
    return {
      describe: () => ({ state: "missing", note: "TRAMP_BANK_MODE=nexus but NEXUS_API_KEY is not set" }),
      listMovements: async () => notConfigured(),
      balance: async () => notConfigured(),
      createPayment: async () => ({ kind: "refused", why: "the bank connection is not set up on this copy" }),
    };
  }
  return createNexusBank({
    client: { baseUrl: env.NEXUS_BASE_URL ?? NEXUS_DEFAULT_BASE_URL, apiKey: env.NEXUS_API_KEY },
    // No setting names the MyBanx tool, its sender email or the return address yet (hand-back to the contract
    // lane): the tool is found by name; payments answer 'refused' (details to copy) until both are set.
    ...(env.TRAMP_PUBLIC_URL === undefined ? {} : { redirectUrl: new URL("/payments/done", env.TRAMP_PUBLIC_URL).toString() }),
  });
}

function notConfigured(): never {
  throw new ApiFailure("upstream_down", "the bank connection is not set up on this copy (no Nexus key)");
}
