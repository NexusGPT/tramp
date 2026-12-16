import { at } from "../../kit.js";
import type { V2Records } from "../../v2/kit.js";
import { AURORE, CAMILLE, MARC, ORG } from "../group.js";

/**
 * Organisation settings version 2's journeys read (invented, ai-agents.md, extension.md and bill-pay.md section 10):
 * the AI setting, Aurore's bills address and the two installs of EXT-1 and EXT-3.
 * No key is written: the AI setting holds route, provider and model with key_state `missing`; AI-1.1 enters the key
 * (encrypted with TRAMP_SECRET_KEY), and the tests answer through the AI port's test fake (docs/CORE-SEAMS-V2.md).
 */
const base = { organisationId: ORG };
const SEEN = at("2026-11-17", "08:30");

export function v2Settings(): V2Records {
  return {
    ai_setting: [{
      ...base, id: "aset_demogroup", route: "own_key", provider: "anthropic", model: "claude-sonnet-5-5", taskModels: null,
      keyCiphertext: null, keyHint: null, keyState: "missing", keyCheckedAt: null, platformTaskId: null, monthlyCap: null,
    }],
    intake_address: [{
      ...base, id: "ina_aurbills1", entityId: AURORE, purpose: "bills", address: "factures-aurore@centres-example.test",
      connectionId: "con_auroremail", route: "alias", routeValue: null, state: "waiting_first_mail", lastSeenAt: null, createdBy: MARC, firstSeenAt: null,
    }],
    client_install: [
      { ...base, id: "cli_camchrome", personId: CAMILLE, kind: "extension", browser: "chrome", version: "1.0.0", managed: false, fetchReceipts: true, recordSites: false, lastSeenAt: SEEN, createdAt: at("2026-11-10", "09:00") },
      { ...base, id: "cli_marcwin1", personId: MARC, kind: "windows", browser: null, version: "1.0.0", managed: false, fetchReceipts: false, recordSites: false, lastSeenAt: SEEN, createdAt: at("2026-11-10", "09:30") },
    ],
  };
}
