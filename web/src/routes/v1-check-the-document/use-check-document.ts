import { useQueryClient } from "@tanstack/react-query";
import { $api } from "../../api/query";
import type { Schemas } from "../../api/index";

/**
 * The server state of Check the document: the check of one document against its payment, and the payment itself.
 * Both reads go out together (no waterfall). Only the check is needed to draw the four details; without the payment
 * the head loses its account line, never the details. Match and close writes one confirmed pair; on success the
 * payment, its documents and To do are refetched (tag invalidation by path), so every surface that shows them agrees.
 */
export function useCheckDocument(movementId: string, documentId: string) {
  const check = $api.useQuery("get", "/v1/movements/{movementId}/documents/{documentId}", {
    params: { path: { movementId, documentId } },
  });
  const movement = $api.useQuery("get", "/v1/movements/{movementId}", { params: { path: { movementId } } });
  return { check, movement };
}

/** The paths a match or a new document makes stale: the payment, its document check, To do, the payments list. */
const DIRTIED = ["/v1/movements/{movementId}", "/v1/movements/{movementId}/documents/{documentId}", "/v1/todo", "/v1/movements"];

function useInvalidate() {
  const client = useQueryClient();
  return () => Promise.all(DIRTIED.map((path) => client.invalidateQueries({ queryKey: ["get", path] })));
}

/** Match and close: POST /v1/movements/{movementId}/match with no accepted difference (that is Compare's job). */
export function useMatchAndClose() {
  const invalidate = useInvalidate();
  return $api.useMutation("post", "/v1/movements/{movementId}/match", { onSuccess: () => void invalidate() });
}

/** Capture again from the web: the person picks a new file; the service reads it and answers its check. */
export function useAddDocument() {
  const invalidate = useInvalidate();
  return $api.useMutation("post", "/v1/movements/{movementId}/documents", { onSuccess: () => void invalidate() });
}

export type MatchAnswer = Schemas["MatchMovementResponse"];
