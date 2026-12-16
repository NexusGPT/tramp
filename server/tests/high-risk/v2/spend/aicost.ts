/**
 * Fixture builders of the AI cost rows. The provider connection is security-roles.md's `connection` with kind
 * `ai_provider` (ai-cost.md section 6: `POST /v1/connections` startConnection, In "kind, provider, label, secret or
 * config"); it is not a row of the version 2 route table (docs/CONTRACT-V2.md: rows that only point at another area),
 * so it is called by its path. Keys and spikes are area stores with no contract schema (ai-cost.md 5.2 and 5.8).
 */
import { expect } from "vitest";
import { expectStatus, insertStore, tid } from "./kit.js";
import type { Rig, SignedIn } from "./kit.js";

export const TEST_SECRET = "sk-ant-admin-TEST0001";

/** Marc connects Anthropic with an admin key (a fake key string; the rig never calls a provider). */
export async function connectAnthropic(rig: Rig, lead: SignedIn, label = "Anthropic, group"): Promise<string> {
  const a = await rig.call("POST", "/v1/connections", { token: lead.token, body: { kind: "ai_provider", provider: "anthropic", label, secret: TEST_SECRET, config: { mayLock: true } } });
  expectStatus(a, 201, "Marc connects Anthropic (startConnection)");
  const id = (a.body as { id?: string; connection?: { id?: string } }).id ?? (a.body as { connection?: { id?: string } }).connection?.id;
  expect(id, "the connection has an id").toMatch(/^con_/);
  return id!;
}

/** A provider key row (ai-cost.md 5.2). */
export function insertKey(rig: Rig, n: number, org: string, connectionId: string, input: { name: string; entityId: string | null; ownerId?: string | null; autoLock?: boolean; state?: string }): string {
  const id = tid("aik", n);
  insertStore(rig, "ai_key", {
    id, organisation_id: org, connection_id: connectionId, external_id: `apikey_tms${n}`, name: input.name, key_hint: null, workspace: "Default",
    provider_state: input.state ?? "active", owner_person_id: input.ownerId ?? null, owner_source: input.ownerId ? "person" : null, entity_id: input.entityId,
    department_id: null, project: null, excluded_from_person_limit: false, auto_lock: input.autoLock ?? false, locked_by_tramp_at: null,
  });
  return id;
}
