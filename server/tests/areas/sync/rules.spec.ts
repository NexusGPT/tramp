import { describe, expect, it } from "vitest";
import { matchSupplier, nameKey } from "../../../src/areas/sync/adapters/supplier-sync.js";
import type { Subject } from "../../../src/areas/sync/adapters/subject-store.js";
import type { SettingRow } from "../../../src/areas/sync/adapters/setting-store.js";
import { csvField, parseChartCsv } from "../../../src/areas/sync/domain/csv.js";
import { planEntry } from "../../../src/areas/sync/domain/entry.js";
import { accountingDateOf, decimalOf, defaultSetting, missingAccountReason } from "../../../src/areas/sync/domain/rules.js";
import { zipOf } from "../../../src/areas/sync/domain/zip.js";

// The pure rules of the sync (accounting-sync.md sections 5 and 7), each with the case that breaks it.
const setting = (over: Partial<SettingRow> = {}): SettingRow => ({ ...defaultSetting("bank_movement"), id: null, entityId: "ent_aurore01", stored: false, ...over });
const subject = (cents: number, lines: Array<[number, string | null]>): Subject => ({
  movementId: "mv_testsync0001", organisationId: "org_demogroup", entityId: "ent_aurore01", kind: "bank_movement", date: "2026-11-13", direction: "out",
  amountCents: cents, currency: "EUR", counterparty: "Parking Meter", reference: null, codingIds: lines.map((_, i) => `cod_t${i}`), missingFields: [],
  lines: lines.map(([c, ref], i) => ({ codingId: `cod_t${i}`, subjectId: `mvl_t${i}`, amountCents: c, currency: "EUR", memo: null, accountRef: ref, accountCode: null, accountName: null, values: {} })),
});

describe("sync rules", () => {
  it("amounts are decimal text from integer minor units, with each currency's own number of decimals, never a float", () => {
    expect([decimalOf(173140, "EUR"), decimalOf(30, "EUR"), decimalOf(5, "EUR"), decimalOf(-5, "EUR"), decimalOf(0, "EUR")]).toEqual(["1731.40", "0.30", "0.05", "-0.05", "0.00"]);
    expect([decimalOf(1000, "JPY"), decimalOf(1000, "ISK"), decimalOf(-7, "KRW")], "the yen, the krona and the won have no decimals").toEqual(["1000", "1000", "-7"]);
    expect(decimalOf(1500, "KWD"), "the dinar has three").toBe("1.500");
    expect(() => decimalOf(0.1 + 0.2, "EUR")).toThrow(/whole minor units/);
    expect(() => decimalOf(100, "XXX")).toThrow(/no minor units known/);
  });

  it("€0.10 and €0.20 lines make an entry of exactly 0.30; lines that do not add up are skipped with the reason", () => {
    const plan = planEntry(subject(30, [[10, "odoo:6040"], [20, "odoo:6040"]]), setting(), "2026-11-13", "odoo:550");
    expect(plan.kind === "entry" && [plan.entry.amount, plan.entry.lines.map((l) => l.amount), plan.entry.counterAccountRef]).toEqual(["0.30", ["0.10", "0.20"], "550"]);
    expect(planEntry(subject(30, [[10, "odoo:6040"]]), setting(), "2026-11-13", null)).toEqual({ kind: "skip", reason: "The lines total 0.10, the payment 0.30" });
  });

  it("a card movement needs the card account; zero never syncs; a kind switched off sends nothing", () => {
    expect(missingAccountReason("card_movement", null)).toBe("Set the card account");
    expect(missingAccountReason("card_movement", { card: "afo_x" })).toBeNull();
    expect(missingAccountReason("bank_movement", null)).toBeNull();
    expect(planEntry(subject(0, [[0, "odoo:1"]]), setting(), "2026-11-13", null)).toEqual({ kind: "skip", reason: "A zero amount does not sync" });
    expect(planEntry(subject(30, [[30, "odoo:1"]]), setting({ enabled: false }), "2026-11-13", null)).toEqual({ kind: "off" });
  });

  it("a date in a closed period moves to the first day of the next open one", () => {
    expect(accountingDateOf("2026-10-17", "2026-10-31")).toEqual({ accountingDate: "2026-11-01", movedFromDate: "2026-10-17" });
    expect(accountingDateOf("2026-10-31", "2026-10-31")).toEqual({ accountingDate: "2026-11-01", movedFromDate: "2026-10-31" });
    expect(accountingDateOf("2026-11-01", "2026-10-31")).toEqual({ accountingDate: "2026-11-01", movedFromDate: null });
  });

  it("a software supplier matches one supplier by name, never two", () => {
    const rows = [{ name: "Delvaux Transport & Logistique BVBA" }, { name: "Garage Nordique SA" }, { name: "Print BV" }, { name: "Print Plus BV" }];
    expect(nameKey("Garage Nordique SA")).toBe("garage nordique");
    expect(matchSupplier(rows, "Delvaux Transport")?.name).toBe("Delvaux Transport & Logistique BVBA");
    expect(matchSupplier(rows, "GARAGE NORDIQUE")?.name).toBe("Garage Nordique SA");
    expect(matchSupplier([...rows, { name: "Delvaux Transport Sud" }], "Delvaux Transport"), "two candidates: none").toBeNull();
    expect(matchSupplier(rows, "Print")?.name, "the exact name wins over a longer one").toBe("Print BV");
  });

  it("an export cell that starts like a formula is neutralised; the chart file names a row with no code", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField("-12.50")).toBe("-12.50");
    expect(csvField('a "b", c')).toBe('"a ""b"", c"');
    expect(parseChartCsv("code,name\n6120,Vehicle\n,Nothing\n")).toEqual({ options: [{ code: "6120", name: "Vehicle" }], refused: [{ line: 3, problem: "no code" }] });
  });

  it("the backup zip holds each file byte for byte", () => {
    const zip = Buffer.from(zipOf([{ name: "a.csv", text: "id\r\nsyi_1\r\n" }, { name: "b.csv", text: "é" }]));
    expect(zip.readUInt32LE(zip.length - 22), "end of central directory").toBe(0x06054b50);
    expect(zip.readUInt16LE(zip.length - 12), "two files").toBe(2);
    const nameLen = zip.readUInt16LE(26);
    const size = zip.readUInt32LE(18);
    expect(zip.subarray(30, 30 + nameLen).toString(), "first name").toBe("a.csv");
    expect(zip.subarray(30 + nameLen, 30 + nameLen + size).toString(), "stored as is").toBe("id\r\nsyi_1\r\n");
  });
});
