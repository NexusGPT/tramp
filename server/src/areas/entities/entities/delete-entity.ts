import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { invalidField, parseInput } from "../input.js";
import { readEntity } from "./entity-read.js";
import { holdingsOf } from "./holdings.js";

const Body = z.object({ confirmName: z.string() }).strict();

/** Postgres refuses a delete that a row still refers to (foreign key violation). */
const isReferenced = (e: unknown): boolean => typeof e === "object" && e !== null && "code" in e && e.code === "23503";

/**
 * DELETE /v1/entities/{entityId} (deleteEntity, rule 10): the person types the entity's name. The primary entity
 * cannot be deleted; an entity holding anything (any row of any store naming it, its bank accounts included) answers
 * 409 conflict naming the kinds and deletes nothing. There is no archive (Q5). Inside one transaction the entity row
 * is locked, the holdings counted again, and a row added meanwhile is still refused by the database's keys.
 */
export async function deleteEntity(ctx: UseCaseContext, entityId: string, body: unknown): Promise<{ id: string; deleted: true }> {
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const entity = await readEntity(db.pool, session, entityId);
  if (b.confirmName.trim() !== entity.name) throw invalidField("confirmName", `type the entity's name exactly: ${entity.name}`);
  if (entity.isPrimary) throw new ApiFailure("conflict", `${entity.name} is the primary entity: it cannot be deleted`);
  return withTransaction(db, async (client) => {
    await client.query(`SELECT 1 FROM entity WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [entityId, session.organisationId]);
    const held = (await holdingsOf(client, entityId)).filter((h) => h.store !== "entity" || h.count > 0);
    const kinds = held.map((h) => `${h.store} (${h.count})`);
    if (entity.bankAccounts.length > 0) kinds.unshift(`bank accounts (${entity.bankAccounts.length})`);
    if (kinds.length > 0) throw new ApiFailure("conflict", `${entity.name} holds records and cannot be deleted: ${kinds.join(", ")}`);
    try {
      await client.query(`DELETE FROM entity WHERE id = $1 AND organisation_id = $2`, [entityId, session.organisationId]);
    } catch (e) {
      if (isReferenced(e)) throw new ApiFailure("conflict", `${entity.name} holds records and cannot be deleted (a record was added meanwhile)`);
      throw e;
    }
    return { id: entityId, deleted: true as const };
  });
}
