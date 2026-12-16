import type { V2 } from "@tramp/contracts";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { insertApp } from "../../../src/areas/developer/adapters/dev-app-store.js";
import { newV2Id } from "../../../src/areas/developer/domain/basics.js";
import { newClientId, newClientSecret, secretHint, sha256 } from "../../../src/areas/developer/domain/secrets.js";
import { startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";

/**
 * The developer part's test rig: the REAL service (high-risk rig: buildApp, the real route files, the real core) on its
 * own scratch database, migrated and seeded with the demo of 17 Nov 2026. Needs TRAMP_DATABASE_URL (a Postgres to
 * create the scratch database on). Every developer store is a table of 0003.
 */
/** The rig's TRAMP_SECRET_KEY (test only): seals webhook signing secrets in the tests. */
export const TEST_SECRET_KEY = "test-only-secret-key-of-the-developer-rig-0001";

export interface DevRig {
  rig: Rig;
  db: CoreDatabase;
  ids: { org: string; marc: string; camille: string; aurore: string; cobalt: string; cobaltMovement: string };
  close(): Promise<void>;
}

export async function startDevRig(name: string): Promise<DevRig> {
  const rig = await startRig({ name, seed: true, envExtra: { TRAMP_SECRET_KEY: TEST_SECRET_KEY } });
  if (!rig.dbUrl) throw new Error(`no scratch database: set TRAMP_DATABASE_URL (setup: ${rig.setupLog.join(" | ")})`);
  const seeded = rig.setupLog.find((l) => l.startsWith("npm run seed"));
  if (!seeded?.includes("exit 0")) throw new Error(`the demo seed did not load: ${seeded ?? "no seed line"}`);
  const db = openDatabase({ TRAMP_DATABASE_URL: rig.dbUrl }, (m, e) => console.error(m, e));
  if (db === null) throw new Error("openDatabase answered null");
  const one = (q: string): string => {
    const v = rig.sql(q)[0]?.[0];
    if (!v) throw new Error(`no row for ${q}`);
    return v;
  };
  const camille = one(`SELECT id FROM person WHERE email = 'camille@centres-example.test'`);
  const ids = {
    org: one(`SELECT organisation_id FROM person WHERE id = '${camille}'`),
    marc: one(`SELECT id FROM person WHERE email = 'marc@centres-example.test'`),
    camille,
    aurore: one(`SELECT id FROM entity WHERE name = 'Centre Aurore' ORDER BY id LIMIT 1`),
    cobalt: one(`SELECT id FROM entity WHERE name = 'Centre Cobalt' ORDER BY id LIMIT 1`),
    cobaltMovement: "",
  };
  ids.cobaltMovement = one(`SELECT id FROM movement WHERE entity_id = '${ids.cobalt}' ORDER BY id LIMIT 1`);
  return {
    rig,
    db,
    ids,
    close: async () => {
      await db.close();
      await rig.close();
    },
  };
}

/** An app written straight into dev_app (test setup: the maker may be a member, whom the admin route refuses). */
export async function seedApp(db: CoreDatabase, a: { org: string; maker: string; grantTypes: string[]; scopes: string[]; redirectUris?: string[]; builtin?: "mcp" | "cli" }): Promise<{ app: V2.DevApp; secret: string }> {
  const secret = newClientSecret();
  const now = "2026-11-17T09:12:00+01:00";
  const app = await insertApp(db.pool, {
    id: newV2Id("dap"), organisationId: a.org, builtin: a.builtin ?? null, name: "Test app", createdBy: a.maker, reach: "organisation",
    grantTypes: a.grantTypes, scopes: a.scopes, redirectUris: a.redirectUris ?? null, clientId: newClientId(), secretSha256: sha256(secret),
    secretHint: secretHint(secret), state: "active", approvedBy: a.maker, approvedAt: now, termsAcceptedAt: now, productionApplication: null,
  });
  return { app, secret };
}
