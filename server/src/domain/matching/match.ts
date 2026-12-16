/**
 * Pairs bank movements with documents: the prototype's rules (prototype/matching/match.js), ported unchanged.
 * Rule order for one movement: b no document expected, c money in, e paid twice, d sure pair,
 * then (once every sure pair is known) f uncertain and g pending.
 * Pure: no I/O, no clock. A document only counts for a movement of the same entity.
 * The exact lines that server/tools/breaks.ts replaces are marked "break N".
 */
import { MATCHING as K } from "./constants.js";
import { days, iban, inWindow, normaliseDocument, normaliseMovement, similar, textHas } from "./normalise.js";
import type { NormDocument, NormMovement } from "./normalise.js";
import type { MatchInput, MatchItem, MatchList, MatchReason, MatchResult, MatchRule, SureRule } from "./types.js";

// ---- rule d signals, in the order they are named ----
function signal(m: NormMovement, d: NormDocument): SureRule | null {
  if (m.ref && m.ref === d.ref) return "equal structured reference and equal amount";
  if (textHas(m.text, d.number)) return "invoice number in the free text and equal amount";
  if (m.iban && m.iban === d.iban) return "counterparty IBAN equal to the supplier IBAN and equal amount";
  return null;
}

/** A structured reference on both sides that is not the same: the rule is that every detail must match. */
const refDiffers = (m: NormMovement, d: NormDocument): boolean => Boolean(m.ref && d.ref && m.ref !== d.ref);

function* combos<T>(arr: readonly T[], size: number, start = 0, cur: T[] = []): Generator<T[]> {
  if (cur.length === size) {
    yield cur.slice();
    return;
  }
  for (let i = start; i < arr.length; i++) {
    const item = arr[i] as T;
    cur.push(item);
    yield* combos(arr, size, i + 1, cur);
    cur.pop();
  }
}

type Extra = { rule: MatchRule; link?: string | null; reason?: MatchReason | null; candidates?: string[] };

/**
 * The currencies beside the cents (multi-entity.md rule 8): each document's read total currency, and each movement's
 * currency with the bank's original amount when it left in another one. Absent (version 1's own callers): EUR.
 */
export interface MatchMoney {
  documents: ReadonlyMap<string, string>;
  movements: ReadonlyMap<string, { currency: string; original: { cents: number; currency: string } | null }>;
}
export type MatchInputWithMoney = MatchInput & { money?: MatchMoney };

export function matchMovements(input: MatchInputWithMoney): MatchResult {
  const movements = input.movements.map(normaliseMovement);
  const docs = input.documents.map(normaliseDocument);
  movements.sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
  const ownIbans = (entityId: string): Set<string> =>
    new Set(input.entities.filter((c) => c.entityId === entityId).flatMap((c) => c.ibans.map((x) => iban(x))));
  const isFee = (m: NormMovement): boolean => {
    const code = m.transactionCode;
    return code !== null && input.feeCodes.some((f) => f.domain === code.domain && f.family === code.family && f.subFamily === code.subFamily);
  };

  const lists: Record<MatchList, MatchItem[]> = { sure: [], uncertain: [], pending: [], paidTwice: [], noDocument: [] };
  const done = new Map<string, MatchItem>();
  const put = (list: MatchList, m: NormMovement, o: Extra): void => {
    const item: MatchItem = {
      movementId: m.id,
      entityId: m.entityId,
      date: m.date,
      rule: o.rule,
      link: o.link ?? null,
      reason: o.reason ?? null,
      candidates: o.candidates ?? [],
    };
    lists[list].push(item);
    done.set(m.id, item);
  };
  // An amount is compared in ONE currency: a document in the movement's own currency by its cents; a document in
  // another currency only through the bank's original amount in that currency, exactly; never converted.
  const docCurrency = (d: NormDocument): string => input.money?.documents.get(d.id) ?? "EUR";
  const mvMoney = (m: NormMovement) => input.money?.movements.get(m.id) ?? { currency: "EUR", original: null };
  const sameCurrency = (m: NormMovement, d: NormDocument): boolean => docCurrency(d) === mvMoney(m).currency;
  const amountsEqual = (m: NormMovement, d: NormDocument): boolean => {
    if (sameCurrency(m, d)) return d.cents === -m.cents;
    const original = mvMoney(m).original;
    return original !== null && original.currency === docCurrency(d) && d.cents === original.cents;
  };
  const candidatesOf = (m: NormMovement): NormDocument[] =>
    docs.filter((d) => d.entityId === m.entityId && amountsEqual(m, d) && inWindow(m.date, d.date));
  const sureByMovement = new Map<string, NormMovement>(); // sure movement id -> movement
  const paidDocs = new Map<string, string>(); // document id -> first sure movement id

  // pass 1: b, c, e, d in date order
  for (const m of movements) {
    if (m.iban && ownIbans(m.entityId).has(m.iban)) {
      put("noDocument", m, { rule: "transfer to another account of the same centre", reason: "own account transfer" });
      continue;
    }
    if (isFee(m)) {
      put("noDocument", m, { rule: "bank fee code", reason: "bank fee" });
      continue;
    }
    if (m.cents > 0) {
      put("pending", m, { rule: "money came in", reason: "money in" });
      continue;
    }
    const cands = candidatesOf(m);
    const only = cands.length === 1 ? cands[0] : undefined;
    // break 1: "document already paid"
    if (only && !refDiffers(m, only) && signal(m, only) && paidDocs.has(only.id)) {
      put("paidTwice", m, { rule: "document already paid by an earlier sure pair", link: paidDocs.get(only.id) ?? null });
      continue;
    }
    const rep = [...sureByMovement.values()].find(
      (s) =>
        s.iban &&
        s.iban === m.iban &&
        s.cents === m.cents &&
        mvMoney(s).currency === mvMoney(m).currency &&
        s.ref &&
        s.ref === m.ref &&
        days(s.date, m.date) >= 0 &&
        days(s.date, m.date) <= K.PAID_TWICE_WINDOW_DAYS,
    );
    // break 2: the repeat rule
    if (rep) {
      put("paidTwice", m, { rule: "same IBAN, amount and reference as an earlier sure payment", link: rep.id });
      continue;
    }
    if (only && !refDiffers(m, only)) {
      const why = signal(m, only);
      if (why) {
        put("sure", m, { rule: why, link: only.id });
        sureByMovement.set(m.id, m);
        paidDocs.set(only.id, m.id);
      }
    }
  }

  // pass 2: f and g for what is left
  for (const m of movements) {
    if (done.has(m.id)) continue;
    const cands = candidatesOf(m);
    const only = cands.length === 1 ? cands[0] : undefined;
    if (only && refDiffers(m, only)) {
      put("uncertain", m, {
        rule: "structured reference present and different from the document reference",
        reason: "reference differs",
        candidates: [only.id],
      });
      continue;
    }
    if (cands.length > 1) {
      put("uncertain", m, { rule: "several documents with the same amount", reason: "several candidates", candidates: cands.map((d) => d.id).sort() });
      continue;
    }
    if (only) {
      // break 4: the name test
      if (similar(m.name, only.name)) put("uncertain", m, { rule: "equal amount and similar supplier name only", reason: "similar name", candidates: [only.id] });
      else put("pending", m, { rule: "no matching document", reason: "no document found" });
      continue;
    }
    const near = m.ref
      ? docs.filter(
          // break 5: the amount tolerance
          (d) => sameCurrency(m, d) && d.entityId === m.entityId && d.ref === m.ref && inWindow(m.date, d.date) && Math.abs(d.cents + m.cents) <= K.AMOUNT_TOLERANCE_CENTS,
        )
      : [];
    if (near.length) {
      put("uncertain", m, {
        rule: "equal reference, amount differs within the limit",
        reason: "reference with amount difference",
        candidates: near.map((d) => d.id).sort(),
      });
      continue;
    }
    const pool = m.iban
      ? docs.filter((d) => sameCurrency(m, d) && d.entityId === m.entityId && d.iban === m.iban && !paidDocs.has(d.id) && inWindow(m.date, d.date))
      : [];
    const found: NormDocument[][] = [];
    for (let size = K.GROUP_MIN_DOCS; size <= K.GROUP_MAX_DOCS; size++) {
      for (const c of combos(pool, size)) if (c.reduce((s, d) => s + d.cents, 0) === -m.cents) found.push(c);
    }
    const group = found[0];
    // break 3: exactly one set adds up
    if (found.length === 1 && group) {
      put("uncertain", m, {
        rule: "amount equals the sum of unpaid documents of one supplier IBAN",
        reason: "group",
        candidates: group.map((d) => d.id).sort(),
      });
      continue;
    }
    put("pending", m, { rule: "no matching document", reason: "no document found" });
  }

  for (const l of Object.values(lists)) l.sort((a, b) => a.movementId.localeCompare(b.movementId));
  const counts: Record<MatchList, number> = {
    sure: lists.sure.length,
    uncertain: lists.uncertain.length,
    pending: lists.pending.length,
    paidTwice: lists.paidTwice.length,
    noDocument: lists.noDocument.length,
  };
  return { counts, total: done.size, lists };
}
