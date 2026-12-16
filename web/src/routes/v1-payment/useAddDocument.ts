import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import { checkPath } from "./paths";

/** The types the service takes (contracts/src/primitives.ts UploadedFile). */
const ACCEPTED = ["application/pdf", "image/jpeg", "image/png"] as const;
type Accepted = (typeof ACCEPTED)[number];
export const ACCEPT_ATTR = ACCEPTED.join(",");

function isAccepted(type: string): type is Accepted {
  return (ACCEPTED as readonly string[]).includes(type);
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(new Error("the file could not be read"));
    reader.readAsDataURL(file);
  });
}

/** refused: the file is not a kind the service takes (said in neutral words, red is kept for late); error: the service failed. */
export type AddState =
  | { kind: "idle" }
  | { kind: "sending"; fileName: string }
  | { kind: "refused"; message: string }
  | { kind: "error"; message: string };

/**
 * Add document: the person picks or drops a PDF or a photo; the service reads its four details against the payment
 * (POST /v1/movements/{id}/documents, which writes no pair) and the check opens on its own screen.
 */
export function useAddDocument(movementId: string) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<AddState>({ kind: "idle" });
  const navigate = useNavigate();

  async function send(file: File) {
    if (state.kind === "sending") return;
    if (!isAccepted(file.type)) {
      setState({ kind: "refused", message: `${file.name} is not a PDF, a JPEG or a PNG. Pick another file.` });
      return;
    }
    setState({ kind: "sending", fileName: file.name });
    try {
      const contentBase64 = await readBase64(file);
      const { data, error } = await api.POST("/v1/movements/{movementId}/documents", {
        params: { path: { movementId } },
        body: { source: "upload", file: { fileName: file.name.slice(0, 200), contentType: file.type, contentBase64 } },
      });
      if (error || !data) {
        setState({ kind: "error", message: error?.error.message ?? "The service did not take the file." });
        return;
      }
      navigate(checkPath(movementId, data.document.id));
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "The file could not be sent." });
    }
  }

  return {
    state,
    input,
    open: () => input.current?.click(),
    send,
    dismiss: () => setState({ kind: "idle" }),
  };
}

export type AddDocument = ReturnType<typeof useAddDocument>;
