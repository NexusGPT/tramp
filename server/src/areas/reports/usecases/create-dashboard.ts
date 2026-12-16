import type { V2 } from "@tramp/contracts";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id } from "../db.js";
import { CreateDashboardBody, parseInput } from "../inputs.js";
import { insertDashboard } from "../stores/dashboards.js";
import { callOf } from "./context.js";

/** POST /v1/dashboards (createDashboard, REP-02): an empty custom dashboard owned by the caller. */
export async function createDashboard(ctx: UseCaseContext, body: unknown): Promise<V2.Dashboard> {
  const c = callOf(ctx);
  const input = parseInput(CreateDashboardBody, body, "body");
  const dashboard: V2.Dashboard = {
    id: newV2Id("dsh"),
    organisationId: c.session.organisationId,
    name: input.name,
    kind: "custom",
    builtInKey: null,
    ownerPersonId: c.session.personId,
    layout: [],
    createdAt: c.now,
    updatedAt: c.now,
    version: 0,
  };
  await insertDashboard(c.sql, dashboard);
  return dashboard;
}
