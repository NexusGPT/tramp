import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { booksRig, seedStore } from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";

/**
 * The sync part's test rig: the REAL service (high-risk rig: buildApp, the real route files, core and jobs) on its own
 * scratch database, migrated and seeded with the demo of 17 Nov 2026. ports.accounting is the fake software buildPorts
 * wires in fake mode (TRAMP_ACCOUNTING_LIVE unset). Needs TRAMP_DATABASE_URL; without it the rig fails loudly, never skips.
 */
export async function syncRig(name: string): Promise<{ rig: Rig; software: FakeAccountingPort }> {
  const rig = await booksRig(`sync${name}`);
  if (!rig.dbUrl) throw new Error(`no scratch database: set TRAMP_DATABASE_URL (setup: ${rig.setupLog.join(" | ")})`);
  const seeded = rig.setupLog.find((l) => l.startsWith("npm run seed"));
  if (!seeded?.includes("exit 0")) throw new Error(`the demo seed did not load: ${seeded ?? "no seed line"}`);
  const software = rig.ports.accounting as FakeAccountingPort | undefined;
  if (typeof software?.syncEntries !== "function") throw new Error("ports.accounting is not the sync's fake software (buildPorts, fake mode)");
  return { rig, software };
}

/** An accounting connection of any provider (the stored fields of accounting-sync.md section 5). */
export function seedConnection(rig: Rig, c: { id: string; entityId: string; provider: string; remoteCompanyId: string | null; baseUrl?: string | null }): string {
  seedStore(rig, "connection", {
    id: c.id, entityId: c.entityId, kind: "accounting", provider: c.provider, state: "linked", accessEndsOn: null, lastReadAt: null,
    label: `${c.provider} ${c.remoteCompanyId ?? "no company"}`, remoteCompanyId: c.remoteCompanyId, baseUrl: c.baseUrl ?? null, isActive: true,
  });
  return c.id;
}

/** A neutral test file standing in for a receipt (docs/CONSTRAINTS.md: no look-alike accounting document). */
export const NEUTRAL_PDF = new TextEncoder().encode("%PDF-1.4\n% tramp neutral test file, no content\n%%EOF\n");
