import { ctxOf } from "../../../core/index.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { parseOr400 } from "../domain/basics.js";
import { AddColumnBody, CreateTableBody, RenameBody } from "../domain/custom.js";
import { addCustomColumn } from "../usecases/add-custom-column.js";
import { CellsBody, changeCustomCells } from "../usecases/change-custom-cells.js";
import { ChangeKeyBody, changeRowKey } from "../usecases/change-row-key.js";
import { createCustomTable } from "../usecases/create-custom-table.js";
import { deleteCustomRows, DeleteRowsBody } from "../usecases/delete-custom-rows.js";
import { listCustomRows } from "../usecases/list-custom-rows.js";
import { listCustomTables } from "../usecases/list-custom-tables.js";
import { renameCustomColumn } from "../usecases/rename-custom-column.js";
import { renameCustomTable } from "../usecases/rename-custom-table.js";
import { setCustomRows, SetRowsBody } from "../usecases/set-custom-rows.js";
import { whenTables, withStatus } from "./gate.js";

const STORES = ["custom_table", "custom_column", "custom_row"] as const;
type P = { tableName: string; columnName: string; rowId: string };
const p = (params: unknown): P => params as P;
const T = "/v1/custom-records/tables";

/** Section 6.5: custom records (DEV-42, DEV-43). Matrix tables are approvals.md's (DEV-44): no route here. */
export function serveCustom(r: RouteRegistrar): void {
  const s = (key: string, h: Parameters<typeof whenTables>[1]) => r.serve(key, whenTables(STORES, h));
  s(`GET ${T}`, async (q) => listCustomTables(ctxOf(q), q.query));
  r.serve(`POST ${T}`, withStatus(201, whenTables(STORES, async (q) => createCustomTable(ctxOf(q), parseOr400(CreateTableBody, q.body)))));
  s(`PATCH ${T}/{tableName}`, async (q) => renameCustomTable(ctxOf(q), p(q.params).tableName, parseOr400(RenameBody, q.body).apiName));
  r.serve(`POST ${T}/{tableName}/columns`, withStatus(201, whenTables(STORES, async (q) => addCustomColumn(ctxOf(q), p(q.params).tableName, parseOr400(AddColumnBody, q.body)))));
  s(`PATCH ${T}/{tableName}/columns/{columnName}`, async (q) => renameCustomColumn(ctxOf(q), p(q.params).tableName, p(q.params).columnName, parseOr400(RenameBody, q.body).apiName));
  s(`GET ${T}/{tableName}/rows`, async (q) => listCustomRows(ctxOf(q), p(q.params).tableName, q.query));
  s(`PUT ${T}/{tableName}/rows`, async (q) => setCustomRows(ctxOf(q), p(q.params).tableName, parseOr400(SetRowsBody, q.body)));
  s(`POST ${T}/{tableName}/rows/append`, async (q) => changeCustomCells(ctxOf(q), p(q.params).tableName, "append", parseOr400(CellsBody, q.body)));
  s(`POST ${T}/{tableName}/rows/remove`, async (q) => changeCustomCells(ctxOf(q), p(q.params).tableName, "remove", parseOr400(CellsBody, q.body)));
  s(`PATCH ${T}/{tableName}/rows/{rowId}`, async (q) => changeRowKey(ctxOf(q), p(q.params).tableName, p(q.params).rowId, parseOr400(ChangeKeyBody, q.body).externalKey));
  s(`DELETE ${T}/{tableName}/rows`, async (q) => deleteCustomRows(ctxOf(q), p(q.params).tableName, parseOr400(DeleteRowsBody, q.body).rowIds));
}
