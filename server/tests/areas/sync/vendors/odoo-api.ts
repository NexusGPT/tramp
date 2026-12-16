import type { Fetcher } from "../../../../src/adapters/accounting/http.js";

/**
 * A FAKE Odoo server for the connector tests: the external JSON-RPC API (`POST /jsonrpc`, services `common` and
 * `object`, execute_kw) over an in-memory database, as Odoo's documentation describes it. No real Odoo, no sign-up,
 * no network. It holds companies, their accounts and moves, checks the key on every call, refuses an account of
 * another company, and can lose its answer AFTER writing (the case "the service stopped after the software wrote").
 */
type Row = Record<string, unknown> & { id: number };
type Cond = [string, string, unknown];

export interface OdooFake {
  fetcher: Fetcher;
  moves: Row[];
  attachments: Row[];
  /** The next account.move create writes the move, then the answer is lost (a network error). */
  dropNextCreateAnswer(): void;
  calls: Array<{ model: string; method: string }>;
}

export function odooApi(o: { database: string; user: string; key: string; companies: Array<{ id: number; name: string; currency: string; accounts: number[] }> }): OdooFake {
  const moves: Row[] = [];
  const attachments: Row[] = [];
  const calls: Array<{ model: string; method: string }> = [];
  const currencies: Row[] = ["EUR", "USD", "GBP", "CHF"].map((name, i) => ({ id: i + 1, name }));
  const accounts: Row[] = o.companies.flatMap((c) => c.accounts.map((a) => ({ id: a, code: String(a), name: `Account ${a}`, company_ids: [c.id], deprecated: false })));
  let nextId = 8800;
  let drop = false;

  const match = (r: Row, [field, op, value]: Cond): boolean => {
    const v = r[field];
    if (op === "=") return Array.isArray(v) ? v.includes(value) : v === value;
    if (op === "!=") return v !== value;
    if (op === "in") return (value as unknown[]).some((x) => (Array.isArray(v) ? v.includes(x) : v === x));
    if (op === ">") return Number(v) > Number(value);
    throw new Error(`fake Odoo: operator ${op}`);
  };
  const table = (model: string): Row[] => {
    if (model === "res.company") return o.companies.map((c) => ({ id: c.id, name: c.name, currency_id: [currencies.find((x) => x.name === c.currency)!.id, c.currency] }));
    if (model === "res.currency") return currencies;
    if (model === "account.account") return accounts;
    if (model === "account.move") return moves;
    if (model === "account.journal") return o.companies.map((c) => ({ id: 70 + c.id, name: "Bank", type: "bank", company_id: c.id }));
    return [];
  };

  function object(model: string, method: string, args: unknown[]): unknown {
    calls.push({ model, method });
    if (method === "search_read") return table(model).filter((r) => ((args[0] as Cond[]) ?? []).every((c) => match(r, c)));
    if (method === "read") return table(model).filter((r) => (args[0] as number[]).includes(r.id));
    if (model === "account.move" && method === "create") {
      const v = (args[0] as Array<Record<string, unknown>>)[0]!;
      const company = o.companies.find((c) => c.id === v.company_id);
      if (!company) throw new Error("Odoo: no such company");
      for (const [, , l] of v.line_ids as Array<[number, number, { account_id: number }]>) {
        if (!company.accounts.includes(l.account_id)) throw new Error(`Odoo: account ${l.account_id} belongs to another company`);
      }
      nextId += 1;
      moves.push({ ...v, id: nextId, state: "draft" });
      if (drop) {
        drop = false;
        throw Object.assign(new Error("connection reset after the move was written"), { lost: true });
      }
      return [nextId];
    }
    const ids = (args[0] as number[]) ?? [];
    const setState = (state: string) => {
      for (const m of moves) if (ids.includes(m.id)) m.state = state;
      return true;
    };
    if (model === "account.move" && method === "action_post") return setState("posted");
    if (model === "account.move" && (method === "button_draft" || method === "button_cancel")) return setState(method === "button_cancel" ? "cancel" : "draft");
    if (model === "ir.attachment" && method === "create") return [attachments.push({ ...(args[0] as Array<Record<string, unknown>>)[0]!, id: 500 + attachments.length })];
    throw new Error(`fake Odoo: ${model}.${method} is not served`);
  }

  const fetcher: Fetcher = async (_url, init) => {
    const { params, id } = JSON.parse(String(init.body)) as { params: { service: string; method: string; args: unknown[] }; id: number };
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200 });
    const fault = (message: string) => new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { message: "Odoo Server Error", data: { message } } }), { status: 200 });
    if (params.service === "common" && params.method === "authenticate") {
      const [db, user, key] = params.args as string[];
      return reply(db === o.database && user === o.user && key === o.key ? 7 : false);
    }
    const [db, uid, key, model, method, args] = params.args as [string, number, string, string, string, unknown[]];
    if (db !== o.database || uid !== 7 || key !== o.key) return fault("Access Denied");
    try {
      return reply(object(model, method, args));
    } catch (error) {
      if ((error as { lost?: boolean }).lost) throw error;
      return fault((error as Error).message);
    }
  };
  return { fetcher, moves, attachments, calls, dropNextCreateAnswer: () => void (drop = true) };
}
