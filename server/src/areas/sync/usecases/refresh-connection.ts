import type { AccountingPort } from "../../../adapters/accounting/port.js";
import { NotSupported } from "../../../adapters/accounting/port.js";
import { withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { writeChartList } from "../adapters/chart-store.js";
import { linkOf, setRefreshed } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import { takeSupplierEdits } from "../adapters/supplier-sync.js";

/** "counts read per list" (refreshAccountingFields' answer; 4.1 "lists read"). */
export interface ListsRead {
  accounts: number;
  vatCodes: number;
  costCentres: number;
  customFields: number;
  journals: number;
  suppliers: number;
  supplierChangesWaiting: number;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Reads the chart and the suppliers of one connection's company (SYNC-03, SYNC-10) and writes them in one transaction.
 * Software down → upstream_down with the software's message; nothing is half written.
 */
export async function refreshConnection(db: CoreDatabase, port: AccountingPort, conn: AccountingConnection, now: string, organisationId: string): Promise<ListsRead> {
  if (conn.remoteCompanyId === null) throw new ApiFailure("conflict", "pick the company in the software first (pickAccountingCompany)");
  const link = await linkOf(db.pool, conn);
  let chart;
  let suppliers;
  try {
    chart = await port.readChart(link);
    suppliers = await port.readSuppliers(link).catch((e: unknown) => {
      if (e instanceof NotSupported) return [];
      throw e;
    });
  } catch (error) {
    throw new ApiFailure("upstream_down", `the software did not answer: ${messageOf(error)}`);
  }
  return withTransaction(db, async (tx) => {
    const read: ListsRead = { accounts: 0, vatCodes: 0, costCentres: 0, customFields: 0, journals: chart.journals.length, suppliers: suppliers.length, supplierChangesWaiting: 0 };
    for (const list of chart.lists) {
      const n = await writeChartList(tx, { organisationId, entityId: conn.entityId, provider: conn.provider, origin: "accounting_software", list });
      if (list.kind === "ledger_account") read.accounts += n;
      else if (list.kind === "vat_code") read.vatCodes += n;
      else if (list.kind === "cost_centre") read.costCentres += n;
      else read.customFields += n;
    }
    read.supplierChangesWaiting = (await takeSupplierEdits(tx, organisationId, suppliers)).waiting;
    await setRefreshed(tx, conn.id, now);
    return read;
  });
}

/** The organisation of an entity (a job has no session; every query of a run is scoped to the entity it processes). */
export async function organisationOfEntity(db: CoreDatabase, entityId: string): Promise<string> {
  const r = await db.pool.query(`SELECT organisation_id FROM entity WHERE id = $1`, [entityId]);
  const org = r.rows[0]?.organisation_id as string | undefined;
  if (!org) throw new Error(`no entity ${entityId}`);
  return org;
}
