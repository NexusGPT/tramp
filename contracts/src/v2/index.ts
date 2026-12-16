/**
 * tramp's contract, version 2 (docs/CONTRACT-V2.md): every record of docs/DATA-MAP.md "Version 2", every request of
 * section 6 of the 23 area files, the money rule, the error words and the default rights.
 * From the package: `import { V2 } from "@tramp/contracts"` then `V2.Expense`, `V2.V2_ROUTES`, `V2.convertMoney`.
 */
export * from "./primitives.js";
export * from "./money.js";
export * from "./errors.js";
export * from "./records.js";
export * from "./routes.js";
export * from "./rights.js";
export * from "./escape.js";
export { V2_ROUTE_ROWS } from "./route-table.js";
export { buildOpenApiV2 } from "./openapi.js";

// One module per area file: the records whose home is that area.
export * from "./accounting-coding.js";
export * from "./accounting-sync.js";
export * from "./ai-agents.js";
export * from "./ai-cost.js";
export * from "./approvals.js";
export * from "./bill-pay.js";
export * from "./budgets.js";
export * from "./cash-forecast.js";
export * from "./dashboards.js";
export * from "./developer-platform.js";
export * from "./expenses.js";
export * from "./extension.js";
export * from "./month-end-close.js";
export * from "./multi-entity.js";
export * from "./notifications.js";
export * from "./procurement.js";
export * from "./receivables.js";
export * from "./reimbursements.js";
export * from "./security-roles.js";
export * from "./sheets.js";
export * from "./travel.js";
export * from "./vendors.js";

// The section-5 stores (docs/DATA-MAP-V2-STORES.md), one module per area under ./stores: `V2.Stores.Budget`.
export * as Stores from "./stores/index.js";
