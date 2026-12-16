import { exactConnector } from "./exact.js";
import type { Fetcher } from "./http.js";
import { odooConnector } from "./odoo.js";
import { NotSupported } from "./port.js";
import type { AccountingPort, Connector, SoftwareLink } from "./port.js";
import { quickbooksConnector } from "./quickbooks.js";
import { xeroConnector } from "./xero.js";

/**
 * The live accounting port (buildPorts with TRAMP_ACCOUNTING_LIVE=yes): each call goes to the connector of the link's
 * provider. A file, interface or SFTP connection never reaches the port (it works through files or a program): any
 * call on one answers not_supported. The core's push(entry) names no connection, so the live port refuses it: the
 * sync's pushEntry, with the entity's own connection, is the one way an entry reaches a live software.
 */
export function liveAccountingPort(fetcher?: Fetcher): AccountingPort {
  const connectors: Record<string, Connector> = {
    odoo: odooConnector(fetcher),
    exact_online: exactConnector(fetcher),
    xero: xeroConnector(fetcher),
    quickbooks_online: quickbooksConnector(fetcher),
  };
  const of = (link: SoftwareLink, operation: string): Connector => {
    const c = connectors[link.provider];
    if (!c) throw new NotSupported(link.provider, operation);
    return c;
  };
  return {
    listCompanies: (link) => of(link, "listCompanies").listCompanies(link),
    readChart: (link) => of(link, "readChart").readChart(link),
    readSuppliers: (link) => of(link, "readSuppliers").readSuppliers(link),
    readLockDate: (link) => of(link, "readLockDate").readLockDate(link),
    findEntry: (link, reference) => of(link, "findEntry").findEntry(link, reference),
    pushEntry: (link, entry) => of(link, "pushEntry").pushEntry(link, entry),
    attachFile: (link, remoteId, file) => of(link, "attachFile").attachFile(link, remoteId, file),
    readEntryState: (link, ids) => of(link, "readEntryState").readEntryState(link, ids),
    async deleteEntry(link, input) {
      if (typeof link === "string" || input === undefined) throw new NotSupported("live", "deleteEntry without a connection");
      return of(link, "deleteEntry").deleteEntry(link, input);
    },
    push: async () => {
      throw new NotSupported("live", "push without a connection (use the sync's pushEntry)");
    },
    remoteSuppliers: async () => {
      throw new NotSupported("live", "remoteSuppliers without a connection (use readSuppliers)");
    },
  };
}
