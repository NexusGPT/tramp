/**
 * The seams of version 2 between the core and the area parts (docs/CONTRACT-V2.md "Seams", docs/CORE-SEAMS-V2.md).
 * Each area part (server/src/areas/<area>/) plugs in here; nobody edits a shared list:
 * 1. jobs: server/src/areas/<area>/jobs.ts exports `jobs: AreaJob[]`, found by glob (jobs.ts);
 * 2. scope: a part registers how to find the entity of its record ids, per path name and id prefix (scope.ts);
 * 3. ports between areas: the owning part registers its port; a caller asks areaPort(name) (area-ports.ts);
 * 4. errors: a handler throws V2Failure for a version 2 code (errors.ts);
 * 5. registries of many providers: To do rows, approval subjects, token authenticators, the sign-in step,
 *    read-only operations (registries.ts); approval subjects and bill approval guards (approvals.ts);
 * 6. the outside systems of version 2 as ports, with their test fakes (outside.ts).
 * The right check of every route is server/src/core/access.ts (registerRolePolicy, with an order).
 */
export * from "./jobs.js";
export * from "./scope.js";
export * from "./area-ports.js";
export * from "./errors.js";
export * from "./registries.js";
export * from "./connection-returns.js";
export * from "./approvals.js";
export * from "./outside.js";
