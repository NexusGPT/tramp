import type { SeedRecords } from "../../kit.js";
import { at } from "../../kit.js";
import { money, signed, type V2Records } from "../../v2/kit.js";
import { AURORE, AURORE_IBAN, CAMILLE, LUMEN, MARC, ORG } from "../group.js";
import { V2ID } from "./ids.js";

/**
 * The books side of version 2 (invented, accounting-coding.md, accounting-sync.md and month-end-close.md 10):
 * the demo chart (ledger accounts, VAT codes, cost centres, projects), the sync settings of Aurore and Lumen
 * (SYNC-1.5), October's ready codings of Aurore and Lumen (ACC-1.3, read by SYNC-2.1), and Aurore's October
 * close: the period, its four written tasks, the accrual draft and the bank statement (CLOSE-1).
 */
const base = { organisationId: ORG };
const field = (id: string, kind: string, name: string, position: number) => ({
  ...base, id, entityId: null, kind, origin: "accounting_software", externalRef: null, name, displayName: name, helperText: null, type: "single_select",
  state: "active", aiEligible: kind !== "project", position, guidance: null, defaultOptionId: null, splittable: true, appears: null, lockedUntilFieldId: null,
});
const option = (id: string, fieldId: string, code: string, name: string, visible = true) => ({ ...base, id, fieldId, code, name, description: null, visible, externalRef: code, entityIds: [] });
const syncSetting = (id: string, entityId: string, subjectKind: string, entryKind: string, accounts: object) => ({
  ...base, id, entityId, subjectKind, enabled: true, entryKind, accounts, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: false, billsOnApproval: false,
});
const task = (id: string, title: string, state: "todo" | "approved") => ({
  ...base, id, templateId: null, closePeriodId: V2ID.closeAurOct, title, group: "Written tasks", assignee: CAMILLE, approver: MARC, dueDate: "2026-11-20", state,
  doneBy: state === "approved" ? CAMILLE : null, doneAt: state === "approved" ? at("2026-11-10", "16:00") : null, evidenceDocumentId: null, note: null,
  approvedBy: state === "approved" ? MARC : null, approvedAt: state === "approved" ? at("2026-11-12", "09:00") : null, sendBackReason: null,
});

export function v2Books(v1: SeedRecords): V2Records {
  const L = V2ID.ledgerField;
  return {
    accounting_field: [field(L, "ledger_account", "Ledger account", 1), field(V2ID.vatField, "vat_code", "VAT code", 2), field(V2ID.costCentreField, "cost_centre", "Cost centre", 3), field(V2ID.projectField, "project", "Project", 4)],
    field_option: [
      option("afo_led6110", L, "6110", "Transport"), option("afo_led6120", L, "6120", "Vehicle maintenance"), option("afo_led6123", L, "6123", "Telephone"),
      option("afo_led6130", L, "6130", "Transport"), option("afo_led6150", L, "6150", "Client meals"), option("afo_led6170", L, "6170", "Kilometres"),
      option("afo_led611000", L, "611000", "Entretien"), option("afo_led612000", L, "612000", "Fournitures", false),
      option("afo_vat000", V2ID.vatField, "0", "0%"), option("afo_vat006", V2ID.vatField, "6", "6%"), option("afo_vat021", V2ID.vatField, "21", "21%"),
      option("afo_ccaur01", V2ID.costCentreField, "AUR", "Aurore"), option("afo_cclum01", V2ID.costCentreField, "LUM", "Lumen"), option("afo_cccob01", V2ID.costCentreField, "COB", "Cobalt"),
    ],
    sync_setting: [AURORE, LUMEN].flatMap((e) => {
      const k = e === AURORE ? "aur" : "lum";
      return [
        syncSetting(`sset_${k}card01`, e, "card_movement", "journal_entry", { card: "499000" }),
        syncSetting(`sset_${k}bill01`, e, "bill", "supplier_bill", { payable: "440000" }),
        syncSetting(`sset_${k}pb0001`, e, "pay_back", "supplier_bill", { payable: "440000" }),
      ];
    }),
    ...readyCodings(v1),
    close_period: [
      { ...base, id: V2ID.closeAurOct, entityId: AURORE, month: "2026-10", state: "open", source: "person", closedBy: null, closedAt: null, closeReason: null, reopenedBy: null, reopenedAt: null, reopenReason: null },
      { ...base, id: V2ID.closeLumOct, entityId: LUMEN, month: "2026-10", state: "closed", source: "person", closedBy: MARC, closedAt: at("2026-11-06", "17:00"), closeReason: null, reopenedBy: null, reopenedAt: null, reopenReason: null },
    ],
    close_task: [task("ctk_aur10petty", "Petty cash count", "todo"), task("ctk_aur10accr", "Review accruals", "todo"), task("ctk_aur10payr", "Payroll check", "approved"), task("ctk_aur10vat0", "VAT check", "approved")],
    accrual: [{
      ...base, id: V2ID.accrualAurOct, entityId: AURORE, month: "2026-10", kind: "bill", state: "draft", postingDate: "2026-10-31", reversalDate: "2026-11-01",
      memo: "Monthly accrual for 2026-10", lineFormat: "per_account", total: money(67230), entryRef: null, reversalRef: null, preparedBy: MARC, syncedBy: null,
    }],
    bank_statement: [{
      ...base, id: V2ID.statementAurOct, entityId: AURORE, bankAccountIban: AURORE_IBAN, periodFrom: "2026-10-01", periodTo: "2026-10-31", source: "bank_link",
      opening: signed(2431000), closing: signed(2109238), totalIn: money(1820000), totalOut: money(2141762), check: "balanced", gap: null, documentId: null, readConfidence: null,
    }],
  };
}

/** One ready coding (ledger 6130, AI value, marked ready by Marc) per October outgoing payment of Aurore and Lumen
 * that version 1 paired; the first Lumen one carries account 612000, archived in Odoo, so SYNC-2 has its one failure. */
function readyCodings(v1: SeedRecords): V2Records {
  const paired = new Set(v1.pairs.filter((p) => p.state === "sure" || p.state === "confirmed").map((p) => p.movementId));
  const october = v1.movements.filter((m) => m.direction === "out" && m.date.startsWith("2026-10") && paired.has(m.id) && (m.entityId === AURORE || m.entityId === LUMEN));
  let lumenFailureGiven = false;
  const coding: V2Records[string] = [];
  const coding_value: V2Records[string] = [];
  for (const m of october) {
    const key = m.id.slice(m.id.indexOf("_") + 1).replace(/[^0-9a-z]/g, "");
    const failing = m.entityId === LUMEN && !lumenFailureGiven;
    if (failing) lumenFailureGiven = true;
    const readyAt = at("2026-11-16", "15:00");
    coding.push({ ...base, id: `cod_${key}`, entityId: m.entityId, subjectType: "movement", subjectId: m.id, state: "ready", source: "ai", confidence: 90, accountingDate: m.date,
      readyByKind: "person", readyBy: MARC, readyAt, syncedAt: null, syncedHow: null, syncRef: null, vatPaid: null, vatRecoverable: null, recoverableShare: null, taxCategory: null, version: 1 });
    coding_value.push({ ...base, id: `cv_${key}`, codingId: `cod_${key}`, fieldId: V2ID.ledgerField, optionId: failing ? "afo_led612000" : "afo_led6130", text: null, flag: null, date: null,
      source: "ai", confidence: 90, reason: "same supplier as earlier payments", readFrom: null, ruleId: null, setBy: MARC, setAt: readyAt, aiOptionId: null, proposalId: null, outsideFilter: false });
  }
  return { coding, coding_value };
}
