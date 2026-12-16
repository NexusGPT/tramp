import { sessionOf } from "../../core/index.js";
import type { UseCaseContext } from "../../ports/index.js";
import { allKinds } from "./kinds.js";
import type { KindEntry } from "./kinds.js";

/** GET /v1/activity/kinds (SEC-26): every kind tramp names, with its words, for the kind filter of W6. */
export function listActivityKinds(ctx: UseCaseContext): { kinds: KindEntry[] } {
  sessionOf(ctx);
  return { kinds: allKinds() };
}
