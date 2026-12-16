import type { UseCaseContext } from "../../../ports/index.js";
import { ownComment } from "./own-comment.js";

/** DELETE /v1/comments/{commentId}: the author deletes; the thread keeps a "deleted" line without the text. */
export const deleteComment = (ctx: UseCaseContext, commentId: string) => ownComment(ctx, commentId, "deleted_at = $2", [ctx.ports.clock.now()]);
