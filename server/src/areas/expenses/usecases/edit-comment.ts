import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ownComment } from "./own-comment.js";

export const EditBody = z.object({ text: z.string().min(1).max(5000) }).strict();

/** PATCH /v1/comments/{commentId}: the author edits; the comment says when. */
export const editComment = (ctx: UseCaseContext, commentId: string, body: z.infer<typeof EditBody>) => ownComment(ctx, commentId, "text = $2, edited_at = $3", [body.text, ctx.ports.clock.now()]);
