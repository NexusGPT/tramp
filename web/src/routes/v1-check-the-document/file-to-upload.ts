import type { Schemas } from "../../api/index";

export type UploadFile = Schemas["AddDocumentBody"]["file"];
type Accepted = UploadFile["contentType"];

/** docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES: 10 MB per photo or file. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED: readonly Accepted[] = ["image/jpeg", "image/png", "application/pdf"];
/** The input's accept list, from the same three types. */
export const ACCEPT_ATTR = ACCEPTED.join(",");

function isAccepted(type: string): type is Accepted {
  return (ACCEPTED as readonly string[]).includes(type);
}

/** Bytes to base64, in chunks, so a 10 MB file does not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** A picked file as the upload body, or the words that refuse it (the same words as EXT-1.2's failure cell). */
export async function fileToUpload(file: File): Promise<{ ok: true; file: UploadFile } | { ok: false; words: string }> {
  if (!isAccepted(file.type)) return { ok: false, words: "A photo (JPEG or PNG) or a PDF only." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, words: "At most 10 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { ok: true, file: { fileName: file.name || "document", contentType: file.type, contentBase64: toBase64(bytes) } };
}
