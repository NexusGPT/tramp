/**
 * The pure rules of the supplier part, on adversarial inputs: the IBAN check, the CSV file (formula escaping, quoted
 * cells), the contract dates and use, the request text, and the public mail domains (rule L6).
 */
import { describe, expect, it } from "vitest";
import { learnableDomain } from "../../../src/areas/suppliers/domain/basics.js";
import { daysLeft, reminderDue, shownStatus, usePercent } from "../../../src/areas/suppliers/domain/contract-view.js";
import { csvRecords, toCsv } from "../../../src/areas/suppliers/domain/csv.js";
import { statusAfterRelease } from "../../../src/areas/suppliers/domain/hold-status.js";
import { isValidIban, maskIban } from "../../../src/areas/suppliers/domain/iban.js";
import { LINK_MARK, requestText } from "../../../src/areas/suppliers/domain/request-text.js";
import { nameKey } from "../../../src/areas/suppliers/adapters/duplicate-store.js";

describe("IBAN (SUP-11)", () => {
  it("accepts a right IBAN in any spacing and case, refuses one changed digit, a short one and junk", () => {
    expect(isValidIban("BE68 5390 0754 7034")).toBe(true);
    expect(isValidIban("be68539007547034")).toBe(true);
    expect(isValidIban("BE68 5390 0754 7035")).toBe(false);
    expect(isValidIban("BE68 5390")).toBe(false);
    expect(isValidIban("DROP TABLE supplier;")).toBe(false);
  });
  it("checks each country's length and the Belgian national check beside mod-97 (FIX-D)", () => {
    const examples = ["BE68 5390 0754 7034", "NL91 ABNA 0417 1643 00", "DE89 3704 0044 0532 0130 00", "FR14 2004 1010 0505 0001 3M02 606", "GB29 NWBK 6016 1331 9268 19",
      "ES91 2100 0418 4502 0005 1332", "IT60 X054 2811 1010 0000 0123 456", "AT61 1904 3002 3457 3201", "CH93 0076 2011 6238 5295 7", "LU28 0019 4006 4475 0000", "PT50 0002 0123 1234 5678 9015 4"];
    for (const iban of examples) expect(isValidIban(iban), `published example ${iban}`).toBe(true);
    expect(isValidIban("BE94 0019 9471 8821 1"), "17 characters for BE, mod-97 holds").toBe(false);
    expect(isValidIban("BE24 0019 9471 8822"), "wrong Belgian national check, mod-97 holds").toBe(false);
    expect(isValidIban("BE69 5390 0754 7034"), "the published example with changed check digits: length and national check hold, mod-97 fails").toBe(false);
    for (const [iban, why] of [["NL58 ABNA 0417 1643 0", "17 characters for NL (18)"], ["NL33 ABNA 0417 1643 000", "19 characters for NL (18)"], ["DE51 3704 0044 0532 0130 0", "21 characters for DE (22)"], ["DE81 3704 0044 0532 0130 000", "23 characters for DE (22)"]]) {
      expect(isValidIban(iban as string), `${why}, mod-97 holds`).toBe(false);
    }
  });
  it("masks all but the country and the last four digits", () => {
    expect(maskIban("BE34 0019 9471 8821")).toBe("BE•• •••• •••• 8821");
    expect(maskIban("BE34 0019 9471 8821")).not.toContain("0019");
  });
});

describe("the status a release returns to (vendors.md:343)", () => {
  it("keeps a recorded status, follows a pending supplier's creation change, and never guesses", () => {
    expect([statusAfterRelease("active", null), statusAfterRelease("inactive", "approved"), statusAfterRelease("unmanaged", null)]).toEqual(["active", "inactive", "unmanaged"]);
    expect([statusAfterRelease("pending", "pending"), statusAfterRelease("pending", "approved"), statusAfterRelease("pending", "rejected"), statusAfterRelease("pending", null)]).toEqual(["pending", "active", "inactive", "pending"]);
    expect([statusAfterRelease(null, "rejected"), statusAfterRelease(null, "pending"), statusAfterRelease(null, null), statusAfterRelease("on_hold", null)]).toEqual(["inactive", "pending", null, null]);
  });
});

describe("the supplier file (SUP-14, SUP-15, HR-SUP-12)", () => {
  it("makes every formula start inert and reads back quotes, commas and line breaks", () => {
    const csv = toCsv(["id", "name"], [["sup_x", '=HYPERLINK("x")'], ["sup_y", "+32 2"], ["sup_z", 'A, "B"\nC']]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"'+32 2"`);
    expect(csvRecords(csv)).toEqual([
      { id: "sup_x", name: `'=HYPERLINK("x")` },
      { id: "sup_y", name: "'+32 2" },
      { id: "sup_z", name: 'A, "B"\nC' },
    ]);
  });
});

describe("contract dates and use (SUP-35, SUP-45, SUP-48)", () => {
  const c = { status: "active", endOn: "2027-01-31", lastDateToAct: "2026-12-17" };
  it("counts the days left and the status from the clock; a decided status stays", () => {
    expect(daysLeft(c, "2026-11-17")).toBe(75);
    expect(shownStatus(c, "2026-11-17")).toBe("ending_soon");
    expect(shownStatus(c, "2026-10-01")).toBe("active");
    expect(shownStatus(c, "2027-02-01")).toBe("ended");
    expect(shownStatus({ ...c, status: "not_renewing" }, "2027-02-01")).toBe("not_renewing");
  });
  it("is due 60 and 30 days before the last date to act, else before the end, and never on other days", () => {
    expect(reminderDue(c, "2026-11-17")?.days).toBe(30);
    expect(reminderDue(c, "2026-10-18")?.days).toBe(60);
    expect(reminderDue(c, "2026-11-18")).toBeNull();
    expect(reminderDue({ ...c, lastDateToAct: null }, "2027-01-01")).toEqual({ days: 30, base: "end", on: "2027-01-31" });
  });
  it("rounds the use down and has none without a total", () => {
    expect(usePercent(400000, 480000)).toBe(83);
    expect(usePercent(0, 0)).toBeNull();
  });
});

describe("request text and mail domains (SUP-24, L6)", () => {
  it("puts the link mark only when a form is asked", () => {
    expect(requestText("Centre Aurore", ["bank_details"], "2026-12-17")).toContain(LINK_MARK);
    expect(requestText("Centre Aurore", ["invoice_copy"], "2026-12-17")).not.toContain(LINK_MARK);
  });
  it("never learns a public mail domain", () => {
    expect(learnableDomain("ops@garagenordique.test")).toBe("garagenordique.test");
    expect(learnableDomain("garage.nordique@GMAIL.com")).toBeNull();
  });
  it("compares names without legal forms and punctuation (SUP-21)", () => {
    expect(nameKey("Delvaux Transport & Logistique BVBA")).toBe(nameKey("Delvaux Transport & Logistique"));
    expect(nameKey("Delvaux Transport")).not.toBe(nameKey("Delvaux Logistique"));
  });
});
