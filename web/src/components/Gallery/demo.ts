/* Demo rows of the gallery, copied from the drawn screens (all invented, made to add up):
   Bills of Aurore, 17 Nov 2026 (hand-bill.js 4.1) and the expense review of Lumen (hand-ops.js W5). */
import type { V2 } from "@tramp/contracts";
import type { StatusTone } from "../StatusWord/StatusWord";

export const eur = (cents: number): V2.Money => ({ cents, currency: "EUR" });

export type BillView = "all" | "drafts" | "approve";

export interface DemoBill {
  id: string;
  initials: string;
  supplier: string;
  number: string;
  cameIn: string;
  /** Days from 17 Nov, to sort by due date. */
  dueDay: number;
  due: string;
  amount: V2.Money;
  tone: StatusTone;
  reading: string;
  view: Exclude<BillView, "all">;
}

export const BILLS: readonly DemoBill[] = [
  { id: "b1", initials: "DT", supplier: "Delvaux Transport & Logistique BVBA", number: "DT-2026-121", cameIn: "By mail · today, 09:12", dueDay: 27, due: "14 Dec", amount: eur(41200), tone: "wait", reading: "Coding to accept", view: "drafts" },
  { id: "b2", initials: "PN", supplier: "Propreté Nova SRL", number: "11-0457", cameIn: "By mail · 16 Nov", dueDay: 29, due: "16 Dec", amount: eur(74525), tone: "ok", reading: "Ready to submit", view: "drafts" },
  { id: "b3", initials: "AV", supplier: "Atelier Verre & Fils", number: "AV-2334", cameIn: "Added by you · 14 Nov", dueDay: 27, due: "14 Dec", amount: eur(131800), tone: "wait", reading: "1 detail to check", view: "drafts" },
  { id: "b4", initials: "SQ", supplier: "Studio Quartz Architecture & Intérieur", number: "SQ-0088", cameIn: "By mail · 13 Nov", dueDay: 26, due: "13 Dec", amount: eur(245000), tone: "wait", reading: "New supplier", view: "drafts" },
  { id: "b5", initials: "HP", supplier: "Hendrickx Print", number: "HP-0931", cameIn: "Photo · 12 Nov", dueDay: 25, due: "12 Dec", amount: eur(18690), tone: "ok", reading: "Ready to submit", view: "drafts" },
  { id: "b6", initials: "DT", supplier: "Delvaux Transport & Logistique BVBA", number: "DT-2026-118", cameIn: "By mail · 12 Nov", dueDay: 25, due: "12 Dec", amount: eur(163346), tone: "wait", reading: "Step 1 of 2", view: "approve" },
];

export interface DemoExpense {
  id: string;
  initials: string;
  person: string;
  memo: string;
  merchant: string;
  date: string;
  amount: V2.Money;
  tone: StatusTone;
  check: string;
  group: "ready" | "look";
  facts: readonly { label: string; value: string }[];
}

export const EXPENSES: readonly DemoExpense[] = [
  { id: "e1", initials: "LU", person: "Lucas Martin", memo: "Client lunch", merchant: "Brasserie du Parc", date: "12 Nov", amount: eur(8640), tone: "ok", check: "Receipt fits", group: "ready",
    facts: [{ label: "Memo", value: "Client lunch" }, { label: "With", value: "Jean Dupont, client" }, { label: "Receipt", value: "Amount, merchant and date fit" }] },
  { id: "e2", initials: "SL", person: "Sophie Laurent", memo: "No receipt", merchant: "Taxis Verts", date: "13 Nov", amount: eur(3420), tone: "wait", check: "No receipt", group: "look",
    facts: [{ label: "Memo", value: "No receipt" }, { label: "Merchant", value: "Taxis Verts" }, { label: "Check", value: "No receipt" }] },
  { id: "e3", initials: "KB", person: "Karim Benali", memo: "Trade fair", merchant: "Hôtel du Midi", date: "10 Nov", amount: eur(14200), tone: "wait", check: "Above the cap", group: "look",
    facts: [{ label: "Memo", value: "Trade fair" }, { label: "Merchant", value: "Hôtel du Midi" }, { label: "Check", value: "Above the cap" }] },
];

export const sumCents = (items: readonly { amount: V2.Money }[]): V2.Money =>
  eur(items.reduce((n, i) => n + i.amount.cents, 0));
