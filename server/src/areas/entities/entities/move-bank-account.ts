import { EntityId, IsoDate, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { idWith, invalidField, parseInput, plainIban } from "../input.js";
import { readEntity } from "./entity-read.js";
import { recordLinks, unlinkedCondition } from "./movement-links.js";
import { BankAccountMove } from "../records.js";

const Body = z.object({ toEntityId: EntityId, effectiveOn: IsoDate }).strict();

export interface MoveAnswer extends BankAccountMove {
  refiledMovementIds: string[];
  /** Movements dated on or after the date that stay in the old entity because they are already linked (paired...). */
  keptMovementIds: string[];
}

/**
 * POST /v1/entities/{entityId}/bank-accounts/{iban}/move (moveBankAccount, rule 11): the account leaves the entity
 * and joins another from `effectiveOn` (not before today). Past movements stay where they are (ENT-HR-11); a movement
 * dated on or after that day moves only while nothing links it yet. One transaction: both entities are locked, the
 * account moves in their bank_accounts, the bank_account_move row is written.
 */
export async function moveBankAccount(ctx: UseCaseContext, entityId: string, iban: string, body: unknown): Promise<MoveAnswer> {
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  if (b.effectiveOn < ctx.ports.clock.today()) throw invalidField("effectiveOn", "a move starts today or later");
  if (b.toEntityId === entityId) throw invalidField("toEntityId", "the account is already this entity's");
  if (!session.entityIds.includes(b.toEntityId)) throw notFound();
  const from = await readEntity(db.pool, session, entityId);
  const to = await readEntity(db.pool, session, b.toEntityId);
  const account = from.bankAccounts.find((a) => plainIban(a.iban) === plainIban(iban));
  if (account === undefined) throw notFound();
  const links = await recordLinks(db.pool, "movement");
  return withTransaction(db, async (client) => {
    await client.query(`SELECT id FROM entity WHERE id = ANY($1::text[]) AND organisation_id = $2 ORDER BY id FOR UPDATE`, [[entityId, to.id], session.organisationId]);
    const later = await client.query<{ id: string }>(`SELECT id FROM bank_account_move WHERE organisation_id = $1 AND upper(replace(iban, ' ', '')) = $2 AND effective_on > $3`, [
      session.organisationId, plainIban(account.iban), b.effectiveOn,
    ]);
    if (later.rowCount !== 0) throw new ApiFailure("conflict", `a later move of this account exists (${later.rows.map((r) => r.id).join(", ")})`);
    const { iban: accountIban, bank, label, currency } = account;
    const stored = { iban: accountIban, bank, label, ...(currency !== "EUR" ? { currency } : {}) };
    await client.query(
      `UPDATE entity SET bank_accounts = (SELECT coalesce(jsonb_agg(a), '[]'::jsonb) FROM jsonb_array_elements(bank_accounts) a WHERE upper(replace(a->>'iban', ' ', '')) <> $3)
        WHERE id = $1 AND organisation_id = $2`,
      [entityId, session.organisationId, plainIban(accountIban)],
    );
    await client.query(`UPDATE entity SET bank_accounts = bank_accounts || $3::jsonb WHERE id = $1 AND organisation_id = $2`, [to.id, session.organisationId, JSON.stringify([stored])]);
    const same = `m.entity_id = $1 AND upper(replace(m.bank_account_iban, ' ', '')) = $3 AND m.date >= $4::date`;
    const moved = await client.query<{ id: string }>(`UPDATE movement m SET entity_id = $2 WHERE ${same} AND ${unlinkedCondition(links)} RETURNING m.id`, [
      entityId, to.id, plainIban(accountIban), b.effectiveOn,
    ]);
    const kept = await client.query<{ id: string }>(`SELECT m.id FROM movement m WHERE m.entity_id = $1 AND m.date >= $3::date
        AND upper(replace(m.bank_account_iban, ' ', '')) = $2 ORDER BY m.date, m.id`, [entityId, plainIban(accountIban), b.effectiveOn]);
    const move = BankAccountMove.parse({
      id: idWith("bam"), organisationId: session.organisationId, iban: accountIban, fromEntityId: entityId, toEntityId: to.id,
      effectiveOn: b.effectiveOn, movedBy: session.personId, movedAt: ctx.ports.clock.now(),
    });
    await client.query(
      `INSERT INTO bank_account_move (id, organisation_id, iban, from_entity_id, to_entity_id, effective_on, moved_by, moved_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [move.id, move.organisationId, move.iban, move.fromEntityId, move.toEntityId, move.effectiveOn, move.movedBy, move.movedAt],
    );
    return { ...move, refiledMovementIds: moved.rows.map((r) => r.id).sort(), keptMovementIds: kept.rows.map((r) => r.id) };
  });
}
