import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getTask as getStored } from "../adapters/directory-store.js";
import type { DevTask } from "../adapters/directory-store.js";

/** GET /v1/tasks/{taskId} (getTask, DEV-16): a deferred task of the organisation, its state and each row's result. */
export async function getTask(ctx: UseCaseContext, taskId: string): Promise<DevTask> {
  const task = await getStored(dbOf(ctx).pool, sessionOf(ctx).organisationId, taskId);
  if (task === null) throw new ApiFailure("not_found", "not found");
  return task;
}
