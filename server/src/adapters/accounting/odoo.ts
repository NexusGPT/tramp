import { amountNumber, companyOf, credentialOf, jsonOf, timedFetch } from "./http.js";
import type { Fetcher } from "./http.js";
import { SoftwareError } from "./port.js";
import type { Connector, ChartList, EntryState, SoftwareLink } from "./port.js";

/**
 * The Odoo connector (SYNC-20), over Odoo's external JSON-RPC API (`POST <address>/jsonrpc`, services `common` and
 * `object`, method execute_kw). One Odoo company per entity: every read and write names company_id. Movements become
 * posted journal entries (account.move, move_type entry) whose ref is "tramp <subject id>"; files become
 * ir.attachment rows on the move. Proven only against recorded replies: UNPROVEN against a live Odoo (no test account).
 */
export function odooConnector(fetcher?: Fetcher): Connector {
  const send = timedFetch(fetcher);
  let callId = 0;
  const uids = new Map<string, number>();

  async function rpc(link: SoftwareLink, service: string, method: string, args: unknown[]): Promise<unknown> {
    if (link.baseUrl === null) throw new SoftwareError("the Odoo address is missing");
    callId += 1;
    const res = await send(`${link.baseUrl.replace(/\/+$/, "")}/jsonrpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: callId }),
    });
    const body = (await jsonOf(res, `Odoo ${method}`)) as { result?: unknown; error?: { message?: string; data?: { message?: string } } };
    if (body.error) throw new SoftwareError(`Odoo: ${body.error.data?.message ?? body.error.message ?? "error"}`);
    return body.result;
  }

  async function exec(link: SoftwareLink, model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}): Promise<unknown> {
    const c = credentialOf(link);
    const uid = uids.get(link.connectionId) ?? (await rpc(link, "common", "authenticate", [c.database, c.user, c.key, {}]));
    if (typeof uid !== "number" || uid <= 0) throw new SoftwareError("Odoo refused the user and key: sign in again");
    uids.set(link.connectionId, uid);
    return rpc(link, "object", "execute_kw", [c.database, uid, c.key, model, method, args, kwargs]);
  }

  const rows = async (link: SoftwareLink, model: string, domain: unknown[], fields: string[]) => (await exec(link, model, "search_read", [domain], { fields })) as Array<Record<string, unknown>>;
  const company = (link: SoftwareLink) => Number(companyOf(link));
  const moveLink = (link: SoftwareLink, id: number) => `${link.baseUrl!.replace(/\/+$/, "")}/web#id=${id}&model=account.move&view_type=form`;

  return {
    async listCompanies(link) {
      return (await rows(link, "res.company", [], ["id", "name"])).map((r) => ({ remoteId: String(r.id), name: String(r.name) }));
    },
    async readChart(link) {
      const cid = company(link);
      const accounts = await rows(link, "account.account", [["company_ids", "in", [cid]], ["deprecated", "=", false]], ["id", "code", "name"]);
      const taxes = await rows(link, "account.tax", [["company_id", "=", cid], ["type_tax_use", "=", "purchase"]], ["id", "name", "description"]);
      const analytic = await rows(link, "account.analytic.account", [["company_id", "in", [cid, false]]], ["id", "code", "name"]);
      const journals = await rows(link, "account.journal", [["company_id", "=", cid]], ["id", "name", "type"]);
      const list = (kind: ChartList["kind"], remoteId: string, name: string, items: Array<Record<string, unknown>>, codeKey: string): ChartList => ({
        kind, remoteId, name, options: items.map((r) => ({ remoteId: String(r.id), code: String(r[codeKey] || r.id), name: String(r.name) })),
      });
      return {
        lists: [list("ledger_account", "account", "Ledger account", accounts, "code"), list("vat_code", "tax", "VAT code", taxes, "description"), list("cost_centre", "analytic", "Cost centre", analytic, "code")],
        journals: journals.map((j) => ({ remoteId: String(j.id), name: String(j.name), type: String(j.type) })),
      };
    },
    async readSuppliers(link) {
      const banks = await rows(link, "res.partner.bank", [["partner_id.supplier_rank", ">", 0]], ["partner_id", "acc_number"]);
      const partners = await rows(link, "res.partner", [["supplier_rank", ">", 0]], ["id", "name", "email"]);
      return partners.map((p) => {
        const bank = banks.find((b) => Array.isArray(b.partner_id) && b.partner_id[0] === p.id);
        return { remoteId: String(p.id), name: String(p.name), email: typeof p.email === "string" ? p.email : null, iban: bank ? String(bank.acc_number) : null };
      });
    },
    async readLockDate(link) {
      const [c] = (await exec(link, "res.company", "read", [[company(link)]], { fields: ["fiscalyear_lock_date"] })) as Array<{ fiscalyear_lock_date?: string | false }>;
      return typeof c?.fiscalyear_lock_date === "string" ? c.fiscalyear_lock_date : null;
    },
    async findEntry(link, reference) {
      const [m] = await rows(link, "account.move", [["ref", "=", reference], ["company_id", "=", company(link)], ["state", "!=", "cancel"]], ["id", "state"]);
      if (!m) return null;
      // Created but never posted (the answer of the create was lost): it is posted now, never created again.
      if (m.state === "draft") await exec(link, "account.move", "action_post", [[Number(m.id)]]);
      return { remoteId: String(m.id), remoteLink: moveLink(link, Number(m.id)) };
    },
    async pushEntry(link, e) {
      if (e.counterAccountRef === null) throw new SoftwareError("Set the bank or card account of this kind in Sync settings");
      const out = e.direction === "out";
      // An amount keeps its currency: in the company's own currency as debit/credit; in another one as amount_currency
      // with its currency_id, which Odoo converts at ITS rate of the date (the converted value is Odoo's, and says so).
      const [c] = (await exec(link, "res.company", "read", [[company(link)]], { fields: ["currency_id"] })) as Array<{ currency_id?: [number, string] }>;
      const own = c?.currency_id?.[1] === e.currency;
      const foreign = own ? null : (await rows(link, "res.currency", [["name", "=", e.currency]], ["id"]))[0];
      if (!own && !foreign) throw new SoftwareError(`Odoo has no currency ${e.currency}: activate it in Odoo first`);
      const line = (account: string, amount: string, name: string, debit: boolean) => {
        const n = amountNumber(amount);
        return [0, 0, own ? { account_id: Number(account), name, debit: debit ? n : 0, credit: debit ? 0 : n } : { account_id: Number(account), name, currency_id: foreign!.id, amount_currency: debit ? n : -n }];
      };
      const lines = e.lines.map((l) => line(l.accountRef!, l.amount, `${e.reference} ${l.memo ?? ""}`.trim(), out));
      lines.push(line(e.counterAccountRef, e.amount, e.reference, !out));
      const move = { move_type: "entry", ref: e.reference, date: e.date, company_id: company(link), ...(e.journalRef ? { journal_id: Number(e.journalRef) } : {}), narration: e.memo, line_ids: lines };
      const id = Number(await exec(link, "account.move", "create", [[move]]).then((r) => (Array.isArray(r) ? r[0] : r)));
      await exec(link, "account.move", "action_post", [[id]]);
      return { remoteId: String(id), remoteLink: moveLink(link, id) };
    },
    async attachFile(link, remoteId, file) {
      const datas = Buffer.from(file.bytes).toString("base64");
      await exec(link, "ir.attachment", "create", [[{ name: file.fileName, datas, mimetype: file.contentType, res_model: "account.move", res_id: Number(remoteId) }]]);
    },
    async readEntryState(link, remoteIds) {
      const found = await rows(link, "account.move", [["id", "in", remoteIds.map(Number)]], ["id", "state"]);
      const out: Record<string, EntryState> = {};
      for (const id of remoteIds) out[id] = found.some((m) => String(m.id) === id && m.state !== "cancel") ? "present" : "deleted";
      return out;
    },
    async deleteEntry(link, input) {
      await exec(link, "account.move", "button_draft", [[Number(input.remoteId)]]);
      await exec(link, "account.move", "button_cancel", [[Number(input.remoteId)]]);
    },
  };
}
