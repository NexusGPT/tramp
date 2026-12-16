import { ctxOf } from "../../../core/index.js";
import type { RouteHandler } from "../../../ports/index.js";
import { AttendeeIn } from "../attendees.js";
import { CommentIn } from "../comments.js";
import { bodyOf, paramOf, queryOf } from "../input.js";
import { addAttendee } from "../usecases/add-attendee.js";
import { addComment } from "../usecases/add-comment.js";
import { deleteComment } from "../usecases/delete-comment.js";
import { EditBody, editComment } from "../usecases/edit-comment.js";
import { ListCommentsQuery, listComments } from "../usecases/list-comments.js";
import { SubscriptionBody, setCommentSubscription } from "../usecases/set-comment-subscription.js";
import { forgetMemo } from "../usecases/forget-memo.js";
import { AckBody, HandbookBody, ackHandbook, getHandbook, publishHandbook, saveHandbook } from "../usecases/handbook.js";
import { ImportBody, importAttendees } from "../usecases/import-attendees.js";
import { listAttendees } from "../usecases/list-attendees.js";
import { CardsQuery, listCards } from "../usecases/list-cards.js";
import { SuggestionsQuery, listMemoSuggestions } from "../usecases/list-memo-suggestions.js";
import { listReadFailures } from "../usecases/list-read-failures.js";
import { OptOutBody, addOptOut, listOptOuts, removeOptOut } from "../usecases/opt-outs.js";
import { PauseBody, pauseReminders } from "../usecases/pause-reminders.js";
import { CardBody, updateCard } from "../usecases/update-card.js";

/** Cards, attendees, memos, comments, the handbook, mailbox opt-outs and the person's reminder pause. */
export const peopleHandlers: Record<string, RouteHandler> = {
  "GET /v1/cards": async (q) => listCards(ctxOf(q), queryOf(q, CardsQuery)),
  "PATCH /v1/cards/{cardId}": async (q) => updateCard(ctxOf(q), paramOf(q, "cardId"), bodyOf(q, CardBody)),
  "GET /v1/attendees": async (q) => listAttendees(ctxOf(q)),
  "POST /v1/attendees": async (q, reply) => {
    const out = await addAttendee(ctxOf(q), bodyOf(q, AttendeeIn));
    reply.code(201);
    return out;
  },
  "POST /v1/attendees/import": async (q, reply) => {
    const out = await importAttendees(ctxOf(q), bodyOf(q, ImportBody));
    reply.code(201);
    return out;
  },
  "GET /v1/memo-suggestions": async (q) => listMemoSuggestions(ctxOf(q), queryOf(q, SuggestionsQuery)),
  "DELETE /v1/memo-rules/{memoRuleId}": async (q) => forgetMemo(ctxOf(q), paramOf(q, "memoRuleId")),
  "GET /v1/comments": async (q) => listComments(ctxOf(q), queryOf(q, ListCommentsQuery)),
  "POST /v1/comments": async (q, reply) => {
    const out = await addComment(ctxOf(q), bodyOf(q, CommentIn));
    reply.code(201);
    return out;
  },
  "PUT /v1/comments/subscription": async (q) => setCommentSubscription(ctxOf(q), bodyOf(q, SubscriptionBody)),
  "PATCH /v1/comments/{commentId}": async (q) => editComment(ctxOf(q), paramOf(q, "commentId"), bodyOf(q, EditBody)),
  "DELETE /v1/comments/{commentId}": async (q) => deleteComment(ctxOf(q), paramOf(q, "commentId")),
  "GET /v1/handbook": async (q) => getHandbook(ctxOf(q)),
  "PUT /v1/handbook": async (q) => saveHandbook(ctxOf(q), bodyOf(q, HandbookBody)),
  "POST /v1/handbook/ack": async (q) => ackHandbook(ctxOf(q), bodyOf(q, AckBody)),
  "POST /v1/handbook/publish": async (q) => publishHandbook(ctxOf(q)),
  "GET /v1/mailbox-opt-outs": async (q) => listOptOuts(ctxOf(q)),
  "POST /v1/mailbox-opt-outs": async (q, reply) => {
    const out = await addOptOut(ctxOf(q), bodyOf(q, OptOutBody));
    reply.code(201);
    return out;
  },
  "DELETE /v1/mailbox-opt-outs/{id}": async (q) => removeOptOut(ctxOf(q), paramOf(q, "id")),
  "PUT /v1/me/reminder-pause": async (q) => pauseReminders(ctxOf(q), bodyOf(q, PauseBody)),
  "GET /v1/read-failures": async (q) => listReadFailures(ctxOf(q)),
};
