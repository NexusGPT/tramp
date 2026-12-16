/**
 * Input and output of the matching rules. Amounts are integer cents with a direction, as in the contract's
 * Money and Movement; the rules themselves are the prototype's (prototype/matching/match.js), unchanged.
 */

/** The bank's transaction code (domain / family / sub-family), used to recognise bank fees. */
export type TransactionCode = { domain: string; family: string; subFamily: string };

export type MatchMovement = {
  id: string;
  entityId: string;
  /** The payment date (the prototype's dateExecution). Calendar date YYYY-MM-DD. */
  date: string;
  direction: "out" | "in";
  /** Always positive; the direction says which way. */
  amountCents: number;
  counterpartyName: string;
  counterpartyIban: string | null;
  /** The structured reference as the bank gives it (+++716/8831/90655+++); only its digits are compared. */
  structuredReference: string | null;
  /** The free remittance text, searched for the invoice number. */
  freeText: string | null;
  transactionCode: TransactionCode | null;
};

export type MatchDocument = {
  id: string;
  entityId: string;
  /** Document date YYYY-MM-DD. */
  date: string;
  /** Document total, positive. */
  totalCents: number;
  /** null when the reader found no supplier name (contract ReadValues.supplier). */
  supplierName: string | null;
  supplierIban: string | null;
  structuredReference: string | null;
  /** The invoice or ticket number. */
  number: string | null;
};

/** The entity's own bank accounts: a payment to one of them needs no document. */
export type MatchEntityAccounts = { entityId: string; ibans: readonly string[] };

export type MatchInput = {
  movements: readonly MatchMovement[];
  documents: readonly MatchDocument[];
  entities: readonly MatchEntityAccounts[];
  /** Transaction codes that mark a bank fee. */
  feeCodes: readonly TransactionCode[];
};

export type MatchList = "sure" | "uncertain" | "pending" | "paidTwice" | "noDocument";

/** The rule sentence of each result, word for word from the prototype (a sure pair's rule fills Pair.rule). */
export type SureRule =
  | "equal structured reference and equal amount"
  | "invoice number in the free text and equal amount"
  | "counterparty IBAN equal to the supplier IBAN and equal amount";
export type MatchRule =
  | SureRule
  | "transfer to another account of the same centre"
  | "bank fee code"
  | "money came in"
  | "document already paid by an earlier sure pair"
  | "same IBAN, amount and reference as an earlier sure payment"
  | "structured reference present and different from the document reference"
  | "several documents with the same amount"
  | "equal amount and similar supplier name only"
  | "equal reference, amount differs within the limit"
  | "amount equals the sum of unpaid documents of one supplier IBAN"
  | "no matching document";

export type MatchReason =
  | "own account transfer"
  | "bank fee"
  | "money in"
  | "reference differs"
  | "several candidates"
  | "similar name"
  | "reference with amount difference"
  | "group"
  | "no document found";

export type MatchItem = {
  movementId: string;
  entityId: string;
  date: string;
  rule: MatchRule;
  /** sure: the paired document id · paidTwice: the earlier movement id · otherwise null. */
  link: string | null;
  reason: MatchReason | null;
  /** uncertain: the candidate document ids, sorted · otherwise empty. */
  candidates: string[];
};

export type MatchResult = {
  counts: Record<MatchList, number>;
  total: number;
  lists: Record<MatchList, MatchItem[]>;
};
