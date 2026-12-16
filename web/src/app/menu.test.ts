import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collectRoutes } from "./collect-routes";
import { buildMenu, FLAT_MENU_MAX, groupOfLocation, isCurrent, type MenuNode } from "./menu";
import type { MenuEntry, RouteDef, Viewer } from "./route-contract";

const example = (name: string): Viewer =>
  JSON.parse(readFileSync(new URL(`../../../contracts/examples/getMe.${name}.json`, import.meta.url), "utf8")) as Viewer;
const marc = example("marc"); // finance lead, every right
const camille = example("camille"); // member, one company, no change_rules

const screen = async () => ({ default: () => null });
const route = (path: string, menu?: MenuEntry): RouteDef => (menu ? { path, screen, menu } : { path, screen });

/** The menu of the drawings (mockups/journeys/rough.js `items` and `SUBS`), one folder per line. */
const DRAWN: Record<string, RouteDef> = {
  "../routes/v1-to-do/route.tsx": route("/to-do", { label: "To do", icon: "list", order: 10 }),
  "../routes/v1-payment/route.tsx": route("/payments", { label: "Payments", icon: "bank", order: 20 }),
  "../routes/bill-4-1-bills/route.tsx": route("/bills", { label: "Bills", icon: "bill", order: 30 }),
  "../routes/bill-4-2-bill/route.tsx": route("/bills/:billId"),
  "../routes/exp/route.tsx": route("/expenses", { label: "Expenses", group: "spend", icon: "cash", order: 10 }),
  "../routes/pay/route.tsx": route("/pay-backs", { label: "Pay-backs", group: "spend", icon: "sw", order: 20 }),
  "../routes/trv/route.tsx": route("/travel", { label: "Travel", group: "spend", order: 30, roles: ["finance_lead", "accountant"] }),
  "../routes/bud/route.tsx": route("/budgets", { label: "Budgets", group: "spend", order: 40, roles: ["finance_lead", "accountant"] }),
  "../routes/sup/route.tsx": route("/suppliers", { label: "Suppliers", group: "spend", order: 50, roles: ["finance_lead", "accountant"] }),
  "../routes/aic/route.tsx": route("/ai-cost", { label: "AI cost", group: "spend", order: 60, roles: ["finance_lead", "accountant"] }),
  "../routes/inv/route.tsx": route("/invoices", { label: "Invoices", group: "money-in", order: 10, roles: ["finance_lead", "accountant"] }),
  "../routes/cash/route.tsx": route("/cash", { label: "Cash", group: "money-in", order: 20, roles: ["finance_lead", "accountant"] }),
  "../routes/acc/route.tsx": route("/accounting", { label: "Accounting", group: "books", order: 10, roles: ["finance_lead", "accountant"] }),
  "../routes/close/route.tsx": route("/close", { label: "Close", group: "books", order: 20, roles: ["finance_lead", "accountant"] }),
  "../routes/rep/route.tsx": route("/reports", { label: "Reports", group: "books", order: 30, roles: ["finance_lead", "accountant"] }),
  "../routes/sheet/route.tsx": route("/sheets", { label: "Sheets", group: "books", order: 40, roles: ["finance_lead", "accountant"] }),
  "../routes/group/route.tsx": route("/group", { label: "Group", group: "company", order: 10, roles: ["finance_lead", "accountant"] }),
  "../routes/settings/route.tsx": route("/settings", { label: "Settings", group: "company", order: 20, needs: "change_rules" }),
};

/** One readable line per node: "To do", "—", "Spend: Expenses, Pay-backs". */
const outline = (nodes: MenuNode[]) =>
  nodes.map((n) => (n.kind === "divider" ? "—" : n.kind === "item" ? n.label : `${n.label}: ${n.items.map((i) => i.label).join(", ")}`));

describe("the side menu builds from the screens' own menu entries", () => {
  const { routes, problems } = collectRoutes(DRAWN);

  it("reads every folder of the drawn menu with no problem", () => {
    expect(problems).toEqual([]);
    expect(routes).toHaveLength(Object.keys(DRAWN).length);
  });

  it("gives the finance lead the drawn menu: three lines, the divider, then four groups", () => {
    expect(outline(buildMenu(routes, marc))).toEqual([
      "To do",
      "Payments",
      "Bills",
      "—",
      "Spend: Expenses, Pay-backs, Travel, Budgets, Suppliers, AI cost",
      "Money in: Invoices, Cash",
      "Books: Accounting, Close, Reports, Sheets",
      "Company: Group, Settings",
    ]);
  });

  it("gives a member with few lines a flat menu, each line with its icon (the employee of the drawings)", () => {
    const nodes = buildMenu(routes, camille);
    expect(outline(nodes)).toEqual(["To do", "Payments", "Bills", "Expenses", "Pay-backs"]);
    expect(nodes.length).toBeLessThanOrEqual(FLAT_MENU_MAX);
    expect(nodes.map((n) => (n.kind === "item" ? n.icon : null))).toEqual(["list", "bank", "bill", "cash", "sw"]);
  });

  it("hides a line whose right the person lacks", () => {
    const labels = (v: Viewer) => JSON.stringify(outline(buildMenu(routes, v)));
    expect(labels(marc)).toContain("Settings");
    expect(labels({ ...marc, rights: { ...marc.rights, change_rules: false } })).not.toContain("Settings");
  });

  it("shows only open lines while the person is still loading", () => {
    expect(outline(buildMenu(routes, null))).toEqual(["To do", "Payments", "Bills", "Expenses", "Pay-backs"]);
  });

  it("adds a new folder's line with no edit to the frame", () => {
    const withProbe = { ...DRAWN, "../routes/zz-probe/route.tsx": route("/probe", { label: "Probe", group: "books", order: 99 }) };
    const nodes = buildMenu(collectRoutes(withProbe).routes, marc);
    expect(outline(nodes)).toContain("Books: Accounting, Close, Reports, Sheets, Probe");
  });

  it("marks the current line and opens its group", () => {
    const nodes = buildMenu(routes, marc);
    expect(isCurrent("/bills", "/bills/bil_123")).toBe(true);
    expect(isCurrent("/bills", "/billsx")).toBe(false);
    expect(isCurrent("/", "/bills")).toBe(false);
    expect(groupOfLocation(nodes, "/close")).toBe("books");
    expect(groupOfLocation(nodes, "/bills")).toBeNull();
  });
});
