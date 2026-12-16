import { createHash, randomInt } from "node:crypto";
import type { CoreDatabase } from "../../../core/index.js";
import { iso, storeCall } from "./store-call.js";

/**
 * sign_in_approval (sap_): the iPhone approval of a computer sign-in (SEC-20). One open request per person: a new one
 * expires the older. The three numbers the iPhone shows are stored in `choices` (schema round 3), the right one
 * among them at a random place; an answer is checked against them.
 */
export interface ApprovalRow {
  id: string;
  organisationId: string;
  personId: string;
  numberShown: number;
  choices: number[];
  state: "waiting" | "approved" | "refused" | "expired";
  expiresAt: string;
  answeredAt: string | null;
}

/** Three distinct numbers from 10 to 99, `shown` among them, in random order. */
export function threeChoices(shown: number): number[] {
  const out = new Set<number>([shown]);
  while (out.size < 3) out.add(randomInt(10, 100));
  return [...out].map((n) => ({ n, k: randomInt(0, 1_000_000) })).sort((a, b) => a.k - b.k).map((x) => x.n);
}

/**
 * F3: an approval belongs to ONE pending sign-in. Its id is derived from that pending sign-in's token hash (one way:
 * the id reveals nothing of the token), so the computer's pending token proves which approval is its own.
 */
export const approvalIdFor = (pendingHash: string): string => `sap_${createHash("sha256").update(`sign-in-approval:${pendingHash}`).digest("hex").slice(0, 40)}`;

const STORE = "sign_in_approval";
type Row = { id: string; organisation_id: string; person_id: string; number_shown: string; choices: number[]; state: ApprovalRow["state"]; expires_at: Date; answered_at: Date | null };
const view = (r: Row): ApprovalRow => ({ id: r.id, organisationId: r.organisation_id, personId: r.person_id, numberShown: Number(r.number_shown), choices: r.choices.map(Number), state: r.state, expiresAt: iso(r.expires_at) ?? "", answeredAt: iso(r.answered_at) });

export async function openApproval(db: CoreDatabase, input: { id: string; organisationId: string; personId: string; app: "web" | "mac" | "windows"; now: string; expiresAt: string }): Promise<ApprovalRow> {
  return storeCall(STORE, async () => {
    await db.pool.query(`UPDATE sign_in_approval SET state = 'expired' WHERE person_id = $1 AND state = 'waiting'`, [input.personId]);
    const shown = randomInt(10, 100);
    const r = await db.pool.query<Row>(
      `INSERT INTO sign_in_approval (id, organisation_id, person_id, sign_in_id, requesting_app, number_shown, choices, state, expires_at, answered_at, answered_device_id)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, 'waiting', $7, NULL, NULL) RETURNING id, organisation_id, person_id, number_shown, choices, state, expires_at, answered_at`,
      [input.id, input.organisationId, input.personId, input.app, shown, threeChoices(shown), input.expiresAt],
    );
    const row = r.rows[0];
    if (!row) throw new Error("sign_in_approval insert returned no row");
    return view(row);
  });
}

export async function approvalOf(db: CoreDatabase, id: string): Promise<ApprovalRow | null> {
  return storeCall(STORE, async () => {
    const r = (await db.pool.query<Row>(`SELECT id, organisation_id, person_id, number_shown, choices, state, expires_at, answered_at FROM sign_in_approval WHERE id = $1`, [id])).rows[0];
    return r ? view(r) : null;
  });
}

export async function waitingApprovalsOf(db: CoreDatabase, scope: { organisationId: string; personId: string }, now: string): Promise<ApprovalRow[]> {
  return storeCall(STORE, async () =>
    (
      await db.pool.query<Row>(
        `SELECT id, organisation_id, person_id, number_shown, choices, state, expires_at, answered_at FROM sign_in_approval
         WHERE organisation_id = $1 AND person_id = $2 AND state = 'waiting' AND expires_at > $3 ORDER BY expires_at DESC`,
        [scope.organisationId, scope.personId, now],
      )
    ).rows.map(view),
  );
}

/** Answers a waiting, live approval once; false when it was answered or expired meanwhile (the caller answers 409). */
export async function answerApproval(db: CoreDatabase, id: string, input: { state: "approved" | "refused"; now: string }): Promise<boolean> {
  return storeCall(STORE, async () => {
    const r = await db.pool.query(`UPDATE sign_in_approval SET state = $2, answered_at = $3 WHERE id = $1 AND state = 'waiting' AND expires_at > $3`, [id, input.state, input.now]);
    return (r.rowCount ?? 0) > 0;
  });
}

/** The phones a person registered (version 1 device_registration): an approval needs one. */
export async function hasPhone(db: CoreDatabase, personId: string): Promise<boolean> {
  return ((await db.pool.query(`SELECT 1 FROM device_registration WHERE person_id = $1 LIMIT 1`, [personId])).rowCount ?? 0) > 0;
}
