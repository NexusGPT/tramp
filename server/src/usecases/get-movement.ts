import { personRef } from "@tramp/contracts";
import type { BankAccount, Candidate, DocumentView, MovementsApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, notFound, sessionOf } from "../core/index.js";
import { chaseView } from "../domain/chase/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { documentView, loadDocument, supplierOf } from "./get-document-check.js";
import { loadMovement } from "./list-movements.js";
import type { Db, MovementRecord } from "./list-movements.js";
import { loadOpenItem } from "./set-reason.js";

const BANK_NAMES: Record<BankAccount["bank"], string> = { belfius: "Belfius", bnp_paribas_fortis: "BNP Paribas Fortis", kbc: "KBC", ing: "ING", other: "Other bank" };
const compact = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/** 'BE12 •••• 2204': built by the service, never by the phone (contracts MaskedIban). */
export function maskIban(iban: string): string {
  const c = compact(iban);
  return `${c.slice(0, 4)} •••• ${c.slice(-4)}`;
}

/** The entity's account the payment left from, as screens name it ('BNP 2204'); an unknown account shows its masked IBAN. */
function accountOf(mv: MovementRecord) {
  const account = mv.bankAccounts.find((a) => compact(a.iban) === compact(mv.bankAccountIban));
  const maskedIban = maskIban(mv.bankAccountIban);
  return account ? { label: account.label, maskedIban, bankName: BANK_NAMES[account.bank] } : { label: maskedIban, maskedIban, bankName: BANK_NAMES.other };
}

/** The finance lead an open item goes to: the organisation's first active finance lead, or null (lone member). */
async function financeLead(q: Db, session: Session) {
  const r = await q.query<{ id: string; name: string }>(
    `SELECT id, name FROM person WHERE organisation_id = $1 AND role = 'finance_lead' AND status = 'active' ORDER BY created_at, id LIMIT 1`,
    [session.organisationId],
  );
  return r.rows[0] ? personRef(r.rows[0]) : null;
}

async function viewOf(ctx: UseCaseContext, q: Db, session: Session, documentId: string, entityId: string): Promise<DocumentView> {
  const doc = await loadDocument(q, session, documentId, entityId);
  if (doc === null) throw new ApiFailure("internal", `document ${documentId} of a pair is not in the pair's entity`);
  return documentView(ctx.ports, doc);
}

/** The uncertain candidates, oldest proposal first: one pair alone, or the pairs sharing one candidateGroup. */
async function candidatesOf(ctx: UseCaseContext, q: Db, session: Session, mv: MovementRecord): Promise<Candidate[]> {
  const r = await q.query<{ id: string; document_id: string; rule: string; candidate_group: string | null }>(
    `SELECT id, document_id, rule, candidate_group FROM pair WHERE movement_id = $1 AND state = 'uncertain' AND entity_id = ANY($2::text[]) ORDER BY created_at, id`,
    [mv.id, session.entityIds],
  );
  const groups = new Map<string, Candidate>();
  for (const p of r.rows) {
    const key = p.candidate_group ?? `single:${p.id}`;
    const c = groups.get(key) ?? { pairIds: [], rule: p.rule, documents: [] };
    c.pairIds.push(p.id);
    c.documents.push(await viewOf(ctx, q, session, p.document_id, mv.entityId));
    groups.set(key, c);
  }
  return [...groups.values()];
}

async function entityRhythm(q: Db, session: Session, entityId: string) {
  const r = await q.query<{ remind: number; hand: number }>(
    `SELECT chase_remind_every_days AS remind, chase_hand_over_after_days AS hand FROM entity WHERE id = $1 AND id = ANY($2::text[])`,
    [entityId, session.entityIds],
  );
  const row = r.rows[0];
  if (!row) throw notFound();
  return { remindEveryDays: row.remind, handOverAfterDays: row.hand };
}

/** GET /v1/movements/{movementId}: One payment, its chase and what is missing (Payment). */
export async function getMovement(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementParams>, undefined, undefined>): Promise<z.infer<typeof MovementsApi.MovementDetail>> {
  const session = sessionOf(ctx);
  const q = dbOf(ctx).pool;
  const mv = await loadMovement(q, session, input.params.movementId);
  if (mv === null) throw notFound();
  const [supplier, item, matched] = await Promise.all([
    supplierOf(q, session.organisationId, mv),
    loadOpenItem(q, session, mv.id),
    q.query<{ document_id: string }>(
      `SELECT document_id FROM pair WHERE movement_id = $1 AND state IN ('sure','confirmed') AND entity_id = ANY($2::text[]) ORDER BY created_at, id LIMIT 1`,
      [mv.id, session.entityIds],
    ),
  ]);
  const open = item !== null && item.state !== "closed";
  const chase = open
    ? chaseView({ item, rhythm: await entityRhythm(q, session, mv.entityId), paidOn: mv.date, today: ctx.ports.clock.today(), handOverTo: await financeLead(q, session) })
    : null;
  const account = accountOf(mv);
  const matchedId = matched.rows[0]?.document_id;
  return {
    movementId: mv.id, entity: { id: mv.entityId, name: mv.entityName }, date: mv.date, amount: mv.amount, direction: mv.direction,
    counterparty: mv.counterparty, counterpartyIban: mv.counterpartyIban, reference: mv.reference, account, state: mv.state,
    supplier: supplier === null ? null : { id: supplier.id, name: supplier.name, email: supplier.email },
    chase,
    expected: { supplier: supplier?.name ?? mv.counterparty, amount: mv.amount, paidOn: mv.date, reference: mv.reference, accountLabel: account.label },
    candidates: await candidatesOf(ctx, q, session, mv),
    matchedDocument: matchedId === undefined ? null : await viewOf(ctx, q, session, matchedId, mv.entityId),
    reason: item?.reason ?? null,
  };
}
