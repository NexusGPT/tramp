import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { parseInput } from "../input.js";
import { readEntities } from "./entity-read.js";
import type { EntityView } from "./entity-view.js";

const Query = z.object({ country: z.string().regex(/^[A-Z]{2}$/).optional(), currency: V2.CurrencyCode.optional() }).strict();

export interface EntityRow {
  id: string;
  name: string;
  country: string;
  homeCurrency: string;
  allowedCurrencies: string[];
  isPrimary: boolean;
  links: EntityView["links"];
  /** The accounting mapping state is accounting-sync.md's (SYNC-13): null until that part offers it. */
  mappingState: null;
  peopleCount: number;
}

/**
 * GET /v1/entities (listEntities): the entities in the caller's scope (an admin sees all, rule 9), filtered by
 * country or home currency. `groupShown` follows version 1's rule: true once the organisation has two or more
 * entities, counted on the whole organisation (the Group menu entry, ENT-01).
 */
export async function listEntities(ctx: UseCaseContext, query: unknown): Promise<{ entities: EntityRow[]; groupShown: boolean }> {
  const q = parseInput(Query, query);
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const views = await readEntities(pool, session);
  const count = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM entity WHERE organisation_id = $1`, [session.organisationId]);
  const rows = views
    .filter((v) => (q.country === undefined || v.country === q.country) && (q.currency === undefined || v.homeCurrency === q.currency))
    .map((v) => ({
      id: v.id,
      name: v.name,
      country: v.country,
      homeCurrency: v.homeCurrency,
      allowedCurrencies: v.allowedCurrencies,
      isPrimary: v.isPrimary,
      links: v.links,
      mappingState: null,
      peopleCount: v.peopleCount,
    }));
  return { entities: rows, groupShown: (count.rows[0]?.n ?? 0) >= 2 };
}
