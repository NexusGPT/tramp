import type { FastifyReply } from "fastify";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import * as B from "../areas/intake/bodies.js";
import { parseInput } from "../areas/intake/input.js";
import { registerIntakeArea } from "../areas/intake/register.js";
import { addIntakeAddress } from "../areas/intake/usecases/add-intake-address.js";
import { getCalendarHint } from "../areas/intake/usecases/get-calendar-hint.js";
import { getExtensionContext } from "../areas/intake/usecases/get-extension-context.js";
import { getMailStatus } from "../areas/intake/usecases/get-mail-status.js";
import { listClients } from "../areas/intake/usecases/list-clients.js";
import { listFetchTasks } from "../areas/intake/usecases/list-fetch-tasks.js";
import { listIntakeAddresses } from "../areas/intake/usecases/list-intake-addresses.js";
import { listMailReadings } from "../areas/intake/usecases/list-mail-readings.js";
import { recordSiteUse } from "../areas/intake/usecases/record-site-use.js";
import { registerClient } from "../areas/intake/usecases/register-client.js";
import { reportFetch } from "../areas/intake/usecases/report-fetch.js";
import { updateClient } from "../areas/intake/usecases/update-client.js";
import { updateIntakeAddress } from "../areas/intake/usecases/update-intake-address.js";
import { updateMailReading } from "../areas/intake/usecases/update-mail-reading.js";

registerIntakeArea();

/**
 * The 14 requests of the intake area (V2.v2RoutesOfFile("v2-intake"); docs/spec/extension.md section 6). Thin: the
 * core already checked the session, the scope of every id and the route's action; each input is parsed here with the
 * area's own schema (a version 2 route carries no schema in the registrar), then the use case runs.
 */
export default function routes(r: RouteRegistrar): void {
  const body = <S extends Parameters<typeof parseInput>[0]>(s: S, v: unknown) => parseInput(s, v, "body");
  const query = <S extends Parameters<typeof parseInput>[0]>(s: S, v: unknown) => parseInput(s, v, "query");
  /** The frozen success status of a create (V2 route table: 201). */
  const created = <T>(reply: FastifyReply, value: T): T => {
    reply.code(201);
    return value;
  };
  const params = <S extends Parameters<typeof parseInput>[0]>(s: S, v: unknown) => parseInput(s, v, "params");
  r.serve("GET /v1/clients", async (q) => listClients(ctxOf(q), query(B.ListClientsQuery, q.query)));
  r.serve("POST /v1/clients", async (q, reply) => created(reply, await registerClient(ctxOf(q), body(B.RegisterClientBody, q.body))));
  r.serve("PATCH /v1/clients/{clientId}", async (q) => updateClient(ctxOf(q), params(B.ClientParams, q.params).clientId, body(B.UpdateClientBody, q.body)));
  r.serve("GET /v1/extension/context", async (q) => getExtensionContext(ctxOf(q), query(B.ExtensionContextQuery, q.query)));
  r.serve("GET /v1/extension/fetch-tasks", async (q) => listFetchTasks(ctxOf(q)));
  r.serve("POST /v1/extension/fetch-tasks/{movementId}", async (q) => reportFetch(ctxOf(q), params(B.FetchParams, q.params).movementId, body(B.ReportFetchBody, q.body)));
  r.serve("GET /v1/extension/mail-status", async (q) => getMailStatus(ctxOf(q), query(B.MailStatusQuery, q.query)));
  r.serve("POST /v1/extension/site-use", async (q) => recordSiteUse(ctxOf(q), body(B.SiteUseBody, q.body)));
  r.serve("GET /v1/intake-addresses", async (q) => listIntakeAddresses(ctxOf(q), query(B.ListAddressesQuery, q.query)));
  r.serve("POST /v1/intake-addresses", async (q, reply) => created(reply, await addIntakeAddress(ctxOf(q), body(B.AddAddressBody, q.body))));
  r.serve("PATCH /v1/intake-addresses/{intakeAddressId}", async (q) =>
    updateIntakeAddress(ctxOf(q), params(B.AddressParams, q.params).intakeAddressId, body(B.UpdateAddressBody, q.body)),
  );
  r.serve("GET /v1/mail-readings", async (q) => listMailReadings(ctxOf(q), query(B.ListReadingsQuery, q.query)));
  r.serve("PATCH /v1/mail-readings/{connectionId}", async (q) => updateMailReading(ctxOf(q), params(B.ReadingParams, q.params).connectionId, body(B.UpdateReadingBody, q.body)));
  r.serve("GET /v1/movements/{movementId}/calendar-hint", async (q) => getCalendarHint(ctxOf(q), params(B.MovementParams, q.params).movementId));
}
