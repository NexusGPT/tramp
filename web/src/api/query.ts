import createQueryClient from "openapi-react-query";
import { api } from "./client";

/**
 * Typed TanStack Query hooks over the generated request list: `$api.useQuery("get", "/v1/bills", {...})`,
 * `$api.useMutation("post", "/v1/bills/{billId}/approve")`. The path and its params, body and answer are all
 * typed from contracts/openapi.json. One cache for the whole app (app/App.tsx QueryClientProvider).
 */
export const $api = createQueryClient(api);
