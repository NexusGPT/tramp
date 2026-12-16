import type { Money } from "@tramp/contracts";
import type { BankMovement } from "../../ports/index.js";

/**
 * The fake bank's account book: the invented demo record of docs/JOURNEYS.md (invented data
 * only). Every IBAN here FAILS the mod-97 check (docs/DIGEST.md trap 2); the adapter-bank
 * spec asserts it. The seed lane may hand the fake its own list instead (`createFakeBank({ feed })`).
 *
 * Values come from contracts/examples (getMovement.garage-nordique, listMovements.aurore-november,
 * listDuplicates.aurore, getBill.elec-benelux-to-pay); nothing here is re-invented beside them.
 */
export const FAKE_AURORE_IBAN = "BE12 3456 7890 2204";

const eur = (cents: number): Money => ({ cents, currency: "EUR" });

function out(
  bankId: string,
  date: string,
  time: string | null,
  cents: number,
  counterparty: string,
  counterpartyIban: string | null,
  reference: string | null,
): BankMovement {
  return { bankId, bankAccountIban: FAKE_AURORE_IBAN, date, time, direction: "out", amount: eur(cents), counterparty, counterpartyIban, reference };
}

export const FAKE_FEED: readonly BankMovement[] = Object.freeze([
  out("FAKE-0001", "2026-10-17", null, 173140, "Garage Nordique", "BE55 0000 0000 4404", "GN-0937"),
  out("FAKE-0002", "2026-11-04", null, 21460, "Brasserie Lumen & Fils Distribution SRL", "BE09 0000 0000 5530", null),
  out("FAKE-0003", "2026-11-10", "09:14", 188101, "Lumiere Print BV", "BE40 0000 0000 1180", "LP-4471"),
  out("FAKE-0004", "2026-11-12", "16:40", 188101, "Lumiere Print BV", "BE40 0000 0000 1180", "LP-4471"),
  out("FAKE-0005", "2026-11-21", null, 81743, "Cabinet Alpha Expertise Comptable SPRL", "BE20 0000 0000 2291", "INV-2291"),
  out("FAKE-0006", "2026-11-24", null, 21460, "Brasserie Lumen & Fils Distribution SRL", "BE09 0000 0000 5530", "BL-5530"),
  out("FAKE-0007", "2026-11-25", null, 38800, "Papeterie Ouest", "BE30 0000 0000 0118", "PO-118"),
  out("FAKE-0008", "2026-11-26", null, 109218, "Elec Benelux Energie NV", "BE62 5100 0754 7060", "+++090/1122/33417+++"),
]);

/** Balance before the Elec Benelux payment: getBill.elec-benelux-to-pay shows €18,407.55 after paying €1,092.18. */
export const FAKE_BALANCES: Readonly<Record<string, Money>> = Object.freeze({
  [FAKE_AURORE_IBAN]: eur(1840755 + 109218),
});
