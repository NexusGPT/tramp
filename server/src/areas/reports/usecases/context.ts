import type pg from "pg";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/index.js";
import { sqlOf } from "../db.js";
import type { Sql } from "../db.js";

/** What every use case of this part reads once per call: the session, the pool, the clock. */
export interface Call {
  session: Session;
  pool: pg.Pool;
  sql: Sql;
  today: string;
  now: string;
}

export function callOf(ctx: UseCaseContext): Call {
  const pool = dbOf(ctx).pool;
  return { session: sessionOf(ctx), pool, sql: sqlOf(pool), today: ctx.ports.clock.today(), now: ctx.ports.clock.now() };
}
