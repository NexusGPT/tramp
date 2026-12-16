import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ROUTES, formatEuro, ibanChecksumOk, percentHalfUp, sumMoney, waitingOf } from "../src/index.js";
import { EntitiesApi } from "../src/index.js";
import type { z } from "zod";

/**
 * The example data the screens are built against (contracts/examples/<operationId>.<variant>.json) must parse
 * against the response schema of its route, and must carry the real-data record of docs/JOURNEYS.md.
 */
const DIR = fileURLToPath(new URL("../examples/", import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));

function load(file: string): unknown {
  return JSON.parse(readFileSync(`${DIR}${file}`, "utf8"));
}

describe("contract examples", () => {
  it("CT-044 there is at least one example for each screen-facing read", () => {
    const ops = new Set(files.map((f) => f.split(".")[0]));
    for (const op of ["getMe", "getTodo", "getMovement", "addDocument", "matchMovement", "draftRequest", "listDuplicates", "listMovements", "listBills", "getBill", "createPaymentOrder", "getGroup", "getRules", "listPeople", "listConnections"]) {
      expect(ops.has(op), `missing example for ${op}`).toBe(true);
    }
  });

  for (const file of files) {
    it(`CT-045 ${file} parses against its route's response schema`, () => {
      const op = file.split(".")[0];
      const route = ROUTES.find((r) => r.operationId === op);
      if (!route) throw new Error(`no route with operationId ${op}`);
      const parsed = route.response.safeParse(load(file));
      expect(parsed.success ? "ok" : JSON.stringify(parsed.error.issues.slice(0, 5))).toBe("ok");
    });
  }
});

type Todo = z.infer<typeof EntitiesApi.TodoResponse>;

describe("the real-data record of docs/JOURNEYS.md, on the example data", () => {
  const todo = EntitiesApi.TodoResponse.parse(load("getTodo.camille.json"));
  const after = EntitiesApi.TodoResponse.parse(load("getTodo.camille-after-j1.json"));

  it("CT-046 To do for Camille: 6 items, €7,706.13 (todo.waitingCount, todo.waitingTotal)", () => {
    expect(todo.waiting.count).toBe(6);
    expect(formatEuro(todo.waiting.total)).toBe("€7,706.13");
  });

  it("CT-047 shared number 1 is the sum of the rows, never a second count", () => {
    for (const t of [todo, after]) {
      const w = waitingOf(t.items);
      expect(t.waiting.count).toBe(w.count);
      expect(t.waiting.total).toEqual(w.total);
      expect(sumMoney(t.cards.map((c) => c.total))).toEqual(w.total);
      expect(t.cards.reduce((n, c) => n + c.count, 0)).toBe(w.count);
      expect(t.cards.map((c) => c.kind)).toEqual(["document", "bill", "paid_twice", "pair"]);
    }
  });

  it("CT-048 after journey 1: 5 items, €5,974.73, Garage Nordique gone, Cabinet Alpha still there", () => {
    expect(after.waiting.count).toBe(5);
    expect(formatEuro(after.waiting.total)).toBe("€5,974.73");
    const names = (t: Todo) => t.items.map((i) => i.supplier.name);
    expect(names(after)).not.toContain("Garage Nordique");
    expect(names(after)).toContain("Cabinet Alpha");
  });

  it("CT-049 Garage Nordique: €1,731.40, paid 17 Oct, 31 days late", () => {
    const gn = todo.items.find((i) => i.supplier.name === "Garage Nordique");
    expect(gn?.kind).toBe("document");
    if (gn?.kind !== "document") return;
    expect(formatEuro(gn.amount)).toBe("€1,731.40");
    expect(gn.paidOn).toBe("2026-10-17");
    expect(gn.daysSincePayment).toBe(31);
  });

  it("CT-050 shared number 2: 60 of 64 matched is 94%", () => {
    expect(percentHalfUp(60, 64)).toBe(94);
    expect(todo.matched.percent).toBe(percentHalfUp(todo.matched.matched, todo.matched.total));
  });
});

describe("invented data never carries an IBAN that could be real", () => {
  it("CT-051 every IBAN in the examples fails the mod-97 check", () => {
    const ibanLike = /\b[A-Z]{2}\d{2}(?: ?[0-9A-Z]{4}){2,7}(?: ?[0-9A-Z]{1,4})?\b/g;
    const found: string[] = [];
    for (const file of files) {
      for (const m of readFileSync(`${DIR}${file}`, "utf8").matchAll(ibanLike)) found.push(m[0]);
    }
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter((i) => ibanChecksumOk(i))).toEqual([]);
  });
  it("CT-052 the check itself recognises a valid published sample IBAN", () => {
    expect(ibanChecksumOk("BE71 0961 2345 6769")).toBe(true);
    expect(ibanChecksumOk("BE71 0961 2345 6760")).toBe(false);
  });
});
