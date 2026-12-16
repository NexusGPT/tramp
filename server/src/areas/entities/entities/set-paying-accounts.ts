import { Iban, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { isValidIban } from "../domain/iban.js";
import { invalidField, parseInput, plainIban } from "../input.js";
import { readEntity } from "./entity-read.js";
import type { EntityView } from "./entity-view.js";

/** A partial map: only the currencies given (a record keyed on the currency enum would demand all 31). */
const Body = z.partialRecord(V2.CurrencyCode, Iban);

/**
 * PUT /v1/entities/{entityId}/paying-accounts (setPayingAccounts, ENT-HR-04): which of the entity's own accounts pays
 * each currency. Refused, naming the currency: a typed IBAN that fails its checks, an account that is not one of the
 * entity's, a currency the entity does not allow. An account the entity holds is taken as it is. A bank account stores no currency yet (BankAccount; schema round 4 in
 * docs/CORE-SEAMS-V2.md), so a franc account set for EUR cannot be told apart: named in the lane's handoff.
 */
export async function setPayingAccounts(ctx: UseCaseContext, entityId: string, body: unknown): Promise<EntityView> {
  const map = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const entity = await readEntity(db.pool, session, entityId);
  const stored: Record<string, string> = {};
  for (const [currency, iban] of Object.entries(map)) {
    const account = entity.bankAccounts.find((a) => plainIban(a.iban) === plainIban(iban));
    // A typed IBAN the company does not hold gets every check, its own first; a held one (read from the bank or
    // seeded) is taken as it is: tramp did not take it from a person (the lead's ruling).
    if (account === undefined && !isValidIban(iban)) throw invalidField(currency, `${iban} fails the IBAN checks (country length, check digits)`);
    if (account === undefined) throw invalidField(currency, `${iban} is not an account of ${entity.name}`);
    if (!entity.allowedCurrencies.includes(currency)) throw invalidField(currency, `currency not allowed for ${entity.name}`);
    stored[currency] = account.iban;
  }
  return withTransaction(db, async (client) => {
    await client.query(`UPDATE entity SET paying_accounts = $3::jsonb WHERE id = $1 AND organisation_id = $2`, [entityId, session.organisationId, JSON.stringify(stored)]);
    return readEntity(client, session, entityId);
  });
}
