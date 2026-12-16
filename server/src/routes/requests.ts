import { RequestsApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { draftRequest } from "../usecases/draft-request.js";
import { sendRequest } from "../usecases/send-request.js";

/**
 * Ask the supplier (journey 2): the draft carries the one-time tap token; only a send holding it emails anyone.
 * The registrar has validated each body already; the parse here gives the use case the contract's own type.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/requests/drafts", async (request) =>
    draftRequest(ctxOf(request), { params: undefined, query: undefined, body: RequestsApi.DraftRequestBody.parse(request.body) }),
  );
  r.serve("POST /v1/requests", async (request) => {
    try {
      return await sendRequest(ctxOf(request), { params: undefined, query: undefined, body: RequestsApi.SendRequestBody.parse(request.body) });
    } catch (err) {
      // the mail port's real error, in the log line (the answer says the same in its message)
      if (err instanceof ApiFailure && err.code === "upstream_down") request.log.error({ err }, "sendRequest: the supplier email did not leave");
      throw err;
    }
  });
}
