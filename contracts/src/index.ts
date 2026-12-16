/** tramp's contract: the one source of every shared shape (docs/CONTRACT.md). Import from "@tramp/contracts". */
export * from "./primitives.js";
export * from "./errors.js";
export * from "./organisation-model.js";
export * from "./stores.js";
export * from "./service-records.js";
export * from "./date-window.js";
export * from "./matching-run.js";
export * from "./api/views.js";
export * from "./people.js";
export * as AuthApi from "./api/auth.js";
export * as OrganisationApi from "./api/organisation.js";
export * as EntitiesApi from "./api/entities.js";
export * as MovementsApi from "./api/movements.js";
export * as RequestsApi from "./api/requests.js";
export * as DuplicatesApi from "./api/duplicates.js";
export * as BillsApi from "./api/bills.js";
export * as PaymentsApi from "./api/payments.js";
export * as SettingsApi from "./api/settings.js";
export * as ExportApi from "./api/export.js";
export * as DevicesApi from "./api/devices.js";
export * as ServiceApi from "./api/service.js";
export * from "./routes.js";
export { OPENAPI_VERSION, API_TITLE, buildOpenApi as buildOpenApiV1 } from "./openapi.js";
/** The served interface description: version 1 plus version 2 (contracts/src/v2/openapi.ts). */
export { buildOpenApiV2 as buildOpenApi } from "./v2/openapi.js";
/** Version 2 (docs/CONTRACT-V2.md): `import { V2 } from "@tramp/contracts"`. */
export * as V2 from "./v2/index.js";
export * from "./shared-numbers.js";
export * from "./version.js";
