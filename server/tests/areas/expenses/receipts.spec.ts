import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig } from "./expenses-rig.js";

type Upload = { items: Array<{ fileName: string; outcome: string; label: string; expenseId: string | null }> };
type Check = { label: string; amount: { receipt: { cents: number }; payment: { cents: number } } | null };
const T = 180_000;
const read = (supplier: string, cents: number, date: string) => readValues({ supplier, total: money(cents), date });
let x: ExpRig;

describe.skipIf(!DB)("expenses: receipts, their check, declarations and the many-file upload", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expreceipts", {
      fixtures: {
        "exp02-parc": read("Brasserie du Parc", 8640, "2026-11-12"),
        "exp10-off": read("Garage Nord", 8639, "2026-11-09"),
        "exp10-same": read("Garage Nord", 4100, "2026-11-09"),
        "exp09-roll": read("Café Lune", 1250, "2026-11-13"),
        "exp30-a": read("Librairie A", 1111, "2026-11-03"),
        "exp30-b": read("Librairie B", 2222, "2026-11-04"),
        "exp30-c": read("Librairie C", 3333, "2026-11-05"),
        "exp30-d": read("Librairie D", 4444, "2026-11-06"),
      },
    });
  }, 240_000);
  afterAll(async () => {
    await x?.close();
  }, 240_000);

  const paired = (mv: string) => Number(x.one(`SELECT count(*) FROM pair WHERE movement_id = '${mv}'`));

  it("EXP-02 a €86.40 receipt dated 12 Nov attaches to the 12 Nov movement, not to the one of 2 Oct", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Window", "member", [x.aurore]);
    const october = x.movement(20, { entityId: x.aurore, date: "2026-10-02", cents: 8640, counterparty: "Brasserie du Parc" });
    const november = x.movement(21, { entityId: x.aurore, date: "2026-11-12", cents: 8640, counterparty: "Brasserie du Parc" });
    x.expense(20, { movementId: october, spender: lucas.personId });
    const novId = x.expense(21, { movementId: november, spender: lucas.personId });
    const up = await x.ok<Upload>(lucas, "POST", "/v1/expenses/missing/upload", { files: [fixtureFile("exp02-parc")] }, 201);
    expect(up.items[0]?.expenseId, "the answer names the 12 Nov expense").toBe(novId);
    expect([paired(november), paired(october)], "paired to 12 Nov only").toEqual([1, 0]);
  });

  it("EXP-09 no photo is stored before Attach; the expense gives the one-day camera-roll window", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Roll", "member", [x.aurore]);
    const mv = x.movement(22, { entityId: x.aurore, date: "2026-11-13", cents: 1250, counterparty: "Café Lune" });
    const id = x.expense(22, { movementId: mv, spender: lucas.personId });
    const seen = await x.ok<{ cameraRollWindow: { from: string; to: string } }>(lucas, "GET", `/v1/expenses/${id}`);
    expect(seen.cameraRollWindow, "the phone filters its own photos on this window").toEqual({ from: "2026-11-12", to: "2026-11-14" });
    expect(paired(mv), "nothing is stored while the person has not tapped Attach").toBe(0);
    await x.ok(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("exp09-roll"), source: "camera_roll" }, 201);
    expect(x.one(`SELECT d.source FROM document d JOIN pair p ON p.document_id = d.id WHERE p.movement_id = '${mv}'`), "control: Attach stores it").toBe("camera_roll");
  });

  it("EXP-10 a receipt one cent off shows 'Not checked' with the two amounts", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Check", "member", [x.aurore]);
    const off = x.expense(23, { movementId: x.movement(23, { entityId: x.aurore, date: "2026-11-09", cents: 8640, counterparty: "Garage Nord" }), spender: lucas.personId });
    const same = x.expense(24, { movementId: x.movement(24, { entityId: x.aurore, date: "2026-11-09", cents: 4100, counterparty: "Garage Nord" }), spender: lucas.personId });
    const a = await x.ok<{ check: Check }>(lucas, "POST", `/v1/expenses/${off}/receipts`, { file: fixtureFile("exp10-off") }, 201);
    expect(a.check.label).toBe("Not checked");
    expect(a.check.amount, "both amounts are shown").toEqual({ receipt: { cents: 8639, currency: "EUR" }, payment: { cents: 8640, currency: "EUR" } });
    const b = await x.ok<{ check: Check }>(lucas, "POST", `/v1/expenses/${same}/receipts`, { file: fixtureFile("exp10-same") }, 201);
    expect(b.check.label, "control: the same amount, supplier and date is checked").toBe("Checked");
  });

  it("EXP-29 a declaration above €75.00 is refused and names the limit", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Declares", "member", [x.aurore]);
    const big = x.expense(25, { movementId: x.movement(25, { entityId: x.aurore, date: "2026-11-08", cents: 8000, counterparty: "Taxi Nuit" }), spender: lucas.personId });
    const small = x.expense(26, { movementId: x.movement(26, { entityId: x.aurore, date: "2026-11-08", cents: 3200, counterparty: "Interparking" }), spender: lucas.personId });
    const body = { what: "Taxi", purpose: "Night visit", whyMissing: "The driver gave no ticket", signedName: "Lucas Declares" };
    const refused = await x.call(lucas, "POST", `/v1/expenses/${big}/declaration`, body);
    expect(refused.status, refused.text).toBe(403);
    expect(refused.text, "the refusal shows the limit").toContain("€75.00");
    expect(x.one(`SELECT count(*) FROM declaration WHERE expense_id = '${big}'`)).toBe("0");
    await x.ok(lucas, "POST", `/v1/expenses/${small}/declaration`, { ...body, what: "Parking" });
    expect(x.one(`SELECT d.source FROM declaration c JOIN document d ON d.id = c.document_id WHERE c.expense_id = '${small}'`), "control: €32.00 is declared").toBe("declaration");
  });

  it("EXP-30 four files dropped on Missing items: three matched, the fourth shows 'no matching expense'", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Drops", "member", [x.cobalt]);
    const ids = [1111, 2222, 3333].map((cents, i) =>
      x.expense(27 + i, { movementId: x.movement(27 + i, { entityId: x.cobalt, date: `2026-11-0${3 + i}`, cents, counterparty: `Librairie ${"ABC"[i]}` }), spender: lucas.personId }),
    );
    const files = ["exp30-a", "exp30-b", "exp30-c", "exp30-d"].map((k) => fixtureFile(k));
    const up = await x.ok<Upload>(lucas, "POST", "/v1/expenses/missing/upload", { files }, 201);
    expect(up.items.slice(0, 3).map((i) => i.expenseId), "three files matched their expense").toEqual(ids);
    expect(up.items[3]?.label, "the fourth names that nothing matched").toBe("no matching expense");
    expect(up.items[3]?.expenseId).toBeNull();
  });
});
