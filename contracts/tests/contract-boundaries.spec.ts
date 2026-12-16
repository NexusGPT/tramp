import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  Connection,
  Entity,
  MATCHING_RUN_DAYS,
  Movement,
  Pair,
  PaymentOrderId,
  UploadedFile,
  WINDOW_DAYS_AFTER,
  WINDOW_DAYS_BEFORE,
  initialsOf,
  paymentInWindow,
  personRef,
} from "../src/index.js";

/** Legacy rows, tightened boundaries, the date window and initials (deltas 1, 5, 7, 8, 10, 12, 15). CT-067 to CT-074. */
describe("store fields added by the second pass read legacy rows (load-boundary defaults)", () => {
  it("CT-067 a movement written before the split parses unchanged (absent parts stay absent = not read); null and 12 digits are accepted", () => {
    const legacy = Movement.parse({
      id: "mv_gn20261017",
      entityId: "ent_aurore01",
      bankAccountIban: "BE12 3456 7890 2204",
      date: "2026-10-17",
      time: null,
      direction: "out",
      amount: { cents: 173140, currency: "EUR" },
      counterparty: "Garage Nordique SRL",
      counterpartyIban: null,
      reference: "GN-0937",
      bankId: "seq-1",
    });
    expect(Object.keys(legacy)).not.toContain("structuredReference");
    expect([legacy.structuredReference ?? null, legacy.executionDate ?? null]).toEqual([null, null]);
    expect(Movement.safeParse({ ...legacy, structuredReference: null, freeText: null, bankTransactionCode: "PMNT-CCRD-OTHR", executionDate: "2026-10-16" }).success).toBe(true);
    expect(Movement.shape.structuredReference.safeParse("090112233417").success).toBe(true);
    expect(Movement.shape.structuredReference.safeParse("+++090/1122/33417+++").success).toBe(false);
  });

  it("CT-068 a connection written before credentials reads null: no credential, so no live call (never a fallback)", () => {
    const legacy = Connection.parse({
      id: "con_auroremb1",
      entityId: "ent_aurore01",
      kind: "mailbox",
      provider: "outlook",
      state: "connected",
      accessEndsOn: null,
      lastReadAt: null,
      label: "aurore@",
    });
    expect(legacy.nexusCredentialId).toBeNull();
    expect(Connection.shape.nexusCredentialId.safeParse("").success).toBe(false);
  });

  it("CT-069 an entity written before sheet languages reads French; German is refused", () => {
    const base = {
      id: "ent_aurore01",
      organisationId: "org_centres01",
      name: "Centre Aurore",
      mailbox: null,
      bankAccounts: [],
      approvalThreshold: { cents: 50000, currency: "EUR" },
      chaseRemindEveryDays: 5,
      chaseHandOverAfterDays: 14,
      createdAt: "2026-01-05T09:00:00+01:00",
    };
    expect(Entity.parse(base).sheetLanguage).toBe("fr");
    expect(Entity.safeParse({ ...base, sheetLanguage: "de" }).success).toBe(false);
  });

  it("CT-070 a pair written before candidate groups reads null (a candidate of one document)", () => {
    const legacy = Pair.parse({ id: "pair_gn000001", movementId: "mv_gn20261017", documentId: "doc_gnphoto01", rule: "same amount", state: "sure", confirmedBy: null, confirmedAt: null, createdAt: "2026-11-17T09:00:00+01:00" });
    expect(legacy.candidateGroup).toBeNull();
  });
});

describe("boundaries the second pass tightened", () => {
  it("CT-071 a payment order id fits SEPA's end-to-end id: 35 characters at most", () => {
    expect(PaymentOrderId.safeParse(`po_${"a".repeat(32)}`).success).toBe(true);
    expect(PaymentOrderId.safeParse(`po_${"a".repeat(33)}`).success).toBe(false);
    expect(PaymentOrderId.safeParse("po_eb5521000").success).toBe(true);
  });

  it("CT-072 the phone sends JPEG: a HEIC upload is refused at the boundary", () => {
    const file = { fileName: "inv-a.heic", contentType: "image/heic", contentBase64: "AAAA" };
    expect(UploadedFile.safeParse(file).success).toBe(false);
    expect(UploadedFile.safeParse({ ...file, fileName: "inv-a.jpg", contentType: "image/jpeg" }).success).toBe(true);
  });

  it("CT-073 the date window: 5 days before to 60 after, both ends in; Cabinet Alpha's 28 Oct document and 29 Oct payment are inside", () => {
    expect([WINDOW_DAYS_BEFORE, WINDOW_DAYS_AFTER, MATCHING_RUN_DAYS]).toEqual([5, 60, 90]);
    expect(paymentInWindow("2026-10-29", "2026-10-28")).toBe(true);
    expect(paymentInWindow("2026-10-23", "2026-10-28")).toBe(true); // 5 before
    expect(paymentInWindow("2026-10-22", "2026-10-28")).toBe(false); // 6 before
    expect(paymentInWindow("2026-12-27", "2026-10-28")).toBe(true); // 60 after
    expect(paymentInWindow("2026-12-28", "2026-10-28")).toBe(false); // 61 after
  });
});

describe("one initials rule for every screen (delta 15)", () => {
  const DIR = fileURLToPath(new URL("../examples/", import.meta.url));
  it("CT-074 personRef gives the initials every example carries", () => {
    const seen: Array<[string, string]> = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === "object" && v !== null) {
        const o = v as Record<string, unknown>;
        if (typeof o.name === "string" && typeof o.initials === "string") seen.push([o.name, o.initials]);
        Object.values(o).forEach(walk);
      }
    };
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".json"))) walk(JSON.parse(readFileSync(`${DIR}${f}`, "utf8")));
    expect(seen.length).toBeGreaterThan(10);
    for (const [name, initials] of seen) expect(`${name} → ${initialsOf(name)}`).toBe(`${name} → ${initials}`);
    expect(personRef({ id: "per_marc0001", name: "Marc Dumont-Vanderstraeten" })).toEqual({ id: "per_marc0001", name: "Marc Dumont-Vanderstraeten", initials: "MD" });
  });
});
