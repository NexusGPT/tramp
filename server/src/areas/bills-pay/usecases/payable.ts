import type pg from "pg";
import type { CoreDatabase } from "../../../core/index.js";
import { loadSession } from "../../../core/index.js";
import type { Session } from "../../../ports/index.js";
import { ApiFailure, requireBillApprovalGuards } from "../../../ports/index.js";
import type { BillForPay, Db, OrderRow } from "../adapters/postgres.js";
import { approvalsGiven, billsForPay } from "../adapters/postgres.js";

/**
 * Every check a bill passes before ANY of its orders goes to the bank, on every path: a first Pay, a run when it is
 * built and again when it is released, a retry's replacement or resend, the daily job (bill-pay.md:531, :533; BILL-59
 * "stops every order and run that holds it"). Read on the LOCKED bill row, inside the caller's transaction, and every
 * read (svc-suppliers' check included) through `q`, the caller's one held connection: never a second one of the pool.
 */
export async function requirePayable(input: { q: pg.PoolClient; session: Session; bill: BillForPay; holdCode: "not_allowed" | "conflict" }): Promise<void> {
  const { q, session, bill, holdCode } = input;
  const supplier = await supplierRefusal(q, bill);
  if (supplier !== null) throw new ApiFailure(holdCode, supplier);
  if (bill.held) throw new ApiFailure(holdCode, `bill ${bill.number} is on hold: it is paid once released`);
  if (bill.paidElsewhere) throw new ApiFailure("conflict", `bill ${bill.number} is marked paid outside tramp`);
  if (bill.stage !== "to_pay") throw new ApiFailure("not_allowed", `bill ${bill.number} is ${bill.stage}: it is paid only once every approval is given`);
  if (!(await approvalsGiven(q, bill.id, session.entityIds))) throw new ApiFailure("not_allowed", `bill ${bill.number} has no live approval: it is not paid`);
  if (bill.fromIban === null) {
    throw new ApiFailure(
      "not_allowed",
      bill.byCurrency ? `${bill.entityName} has no paying account for ${bill.currency}: add one to its paying accounts` : `${bill.entityName} has no bank account to pay from`,
    );
  }
  await requireBillApprovalGuards({ billId: bill.id, organisationId: session.organisationId, session, db: q as pg.PoolClient });
}

/**
 * An order about to leave with no person asking (the daily job, a release decision or its after-commit step): its
 * bill is checked again on its locked row, in the name of the person who made the order (requirePayable). The answer
 * is that session, or why the order must keep waiting. Every read goes through `q`, the caller's ONE connection in its
 * transaction: it sees that transaction's own writes, and no second connection of the pool is borrowed while `q` is
 * held (the reader's risks 4 and 5).
 */
export async function orderStillPayable(q: pg.PoolClient, order: OrderRow): Promise<{ session: Session } | { why: string }> {
  if (order.billId === null || order.createdBy === null) return { why: "the person who made this order is not known" };
  const loaded = await loadSession(oneQueryAtATime(q), order.createdBy);
  if (loaded === null || loaded.status !== "active") return { why: "the person who made this order no longer has access" };
  try {
    const [bill] = await billsForPay(q, loaded.session, [order.billId], { lock: true });
    await requirePayable({ q, session: loaded.session, bill: bill!, holdCode: "conflict" });
  } catch (e) {
    if (!(e instanceof ApiFailure) || e.code === "internal") throw e;
    return { why: e.code === "not_found" ? "the person who made this order no longer sees its bill" : e.message };
  }
  return { session: loaded.session };
}

/**
 * The caller's one connection, as the database loadSession reads through (`pool.query` only). loadSession sends
 * three reads at once; on one connection they are sent one after another (pg deprecates overlapping queries on a
 * client).
 */
function oneQueryAtATime(q: pg.PoolClient): CoreDatabase {
  let last: Promise<unknown> = Promise.resolve();
  const query = (...args: Parameters<pg.PoolClient["query"]>) => {
    const next = last.then(() => (q.query as (...a: unknown[]) => Promise<unknown>)(...args));
    last = next.catch(() => undefined);
    return next;
  };
  return { pool: { query } } as unknown as CoreDatabase;
}

// ------------------------------------------------------------------ the supplier's status (vendors.md section 7)

/** "Only `active` suppliers are paid. `on_hold` refuses every new payment order. `pending` waits. `unmanaged` is paid." */
const PAYABLE_STATUSES: readonly string[] = ["active", "unmanaged"];
const WHY: Record<string, string> = { on_hold: "is on hold: release it before paying", pending: "waits for its approval", inactive: "is inactive" };

type IsSupplierPayable = (pool: pg.Pool, organisationId: string, supplierId: string) => Promise<{ payable: boolean; reason: string | null }>;
/** svc-suppliers' isSupplierPayable (server/src/areas/suppliers/payable.ts), loaded when that part is merged. */
const SUPPLIERS_PAYABLE = "../../suppliers/payable.js";
let suppliersPart: Promise<IsSupplierPayable | null> | null = null;

/**
 * THE one call to svc-suppliers' isSupplierPayable (HR-SUP-04), when its file is present; the same rule is read from
 * the locked row's supplier.status in every case, so a missing part never lets a held supplier be paid. It runs on
 * `q`, the caller's held connection (it reads one supplier row with one query): a second connection borrowed while
 * the caller holds one would let ten requests at once wait for ever on the pool's ten.
 */
export async function supplierRefusal(q: pg.PoolClient, bill: Pick<BillForPay, "organisationId" | "supplierId" | "supplierName" | "supplierStatus">): Promise<string | null> {
  if (!PAYABLE_STATUSES.includes(bill.supplierStatus)) return `${bill.supplierName} ${WHY[bill.supplierStatus] ?? `has the status ${bill.supplierStatus}`}`;
  suppliersPart ??= import(SUPPLIERS_PAYABLE).then(
    (m: unknown) => (m as { isSupplierPayable?: IsSupplierPayable }).isSupplierPayable ?? null,
    (e: unknown) => {
      if ((e as { code?: string }).code === "ERR_MODULE_NOT_FOUND") return null;
      throw e;
    },
  );
  const isSupplierPayable = await suppliersPart;
  if (isSupplierPayable === null) return null;
  const said = await isSupplierPayable(q as unknown as pg.Pool, bill.organisationId, bill.supplierId); // one query: a client serves it
  return said.payable ? null : `${bill.supplierName}: ${said.reason ?? "not payable"}`;
}
