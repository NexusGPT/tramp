/**
 * Loads the 73 invented movements of the matching prototype (prototype/matching/data/, copied byte for byte)
 * and turns them into the domain's input. Prototype amounts are signed euros: cents = round(amount × 100),
 * negative = money out (prototype match.js toCents). Every file is parsed with a schema, never cast.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { MatchInput, MatchList } from "../../../src/domain/matching/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const readJson = (file: string): unknown => JSON.parse(readFileSync(join(HERE, file), "utf8"));

const ProtoMovement = z.object({
  id: z.string(),
  companyId: z.string(),
  amount: z.number(),
  counterpartReference: z.string().nullable().optional(),
  counterpartName: z.string(),
  domain: z.string().optional(),
  family: z.string().optional(),
  subFamily: z.string().optional(),
  remittanceStructuredRef: z.string().nullable().optional(),
  remittanceUnstructured: z.string().nullable().optional(),
  dateExecution: z.string(),
});
const ProtoDocument = z.object({
  id: z.string(),
  companyId: z.string(),
  supplierName: z.string(),
  supplierIban: z.string().nullable().optional(),
  number: z.string().nullable().optional(),
  date: z.string(),
  total: z.number(),
  structuredRef: z.string().nullable().optional(),
});
const Code = z.object({ domain: z.string(), family: z.string(), subFamily: z.string() });
const ProtoCentres = z.object({
  centres: z.array(z.object({ companyId: z.string(), accounts: z.array(z.object({ iban: z.string() })) })),
  feeCodes: z.array(Code),
});
const ExpectedAnswer = z.object({
  list: z.enum(["sure", "uncertain", "pending", "paidTwice", "noDocument"]),
  link: z.string().nullable(),
  reason: z.string().nullable(),
  candidates: z.array(z.string()).optional(),
});
export type ExpectedAnswer = { list: MatchList; link: string | null; reason: string | null; candidates?: string[] };

export type MatchingFixture = { movementIds: string[]; input: MatchInput; expected: Record<string, ExpectedAnswer> };

export function loadMatchingFixture(): MatchingFixture {
  const movements = z.array(ProtoMovement).parse(readJson("movements.json"));
  const documents = z.array(ProtoDocument).parse(readJson("documents.json"));
  const centres = ProtoCentres.parse(readJson("centres.json"));
  const expected = z.record(z.string(), ExpectedAnswer).parse(readJson("expected.json"));

  const input: MatchInput = {
    movements: movements.map((m) => {
      const cents = Math.round(m.amount * 100);
      const code = m.domain !== undefined && m.family !== undefined && m.subFamily !== undefined
        ? { domain: m.domain, family: m.family, subFamily: m.subFamily }
        : null;
      return {
        id: m.id,
        entityId: m.companyId,
        date: m.dateExecution,
        direction: cents > 0 ? ("in" as const) : ("out" as const),
        amountCents: Math.abs(cents),
        counterpartyName: m.counterpartName,
        counterpartyIban: m.counterpartReference || null,
        structuredReference: m.remittanceStructuredRef || null,
        freeText: m.remittanceUnstructured || null,
        transactionCode: code,
      };
    }),
    documents: documents.map((d) => ({
      id: d.id,
      entityId: d.companyId,
      date: d.date,
      totalCents: Math.round(d.total * 100),
      supplierName: d.supplierName,
      supplierIban: d.supplierIban || null,
      structuredReference: d.structuredRef || null,
      number: d.number || null,
    })),
    entities: centres.centres.map((c) => ({ entityId: c.companyId, ibans: c.accounts.map((a) => a.iban) })),
    feeCodes: centres.feeCodes,
  };
  return { movementIds: movements.map((m) => m.id), input, expected };
}
