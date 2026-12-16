import type { LinkSigner, SignedLinkRefusal } from "./links.js";

/** Why a write through a signed link was refused: the link's own refusals, a key already written, a size or a type not the one signed. */
export type WriteRefusal = SignedLinkRefusal | "used" | "size" | "type";
export type AcceptedWrite = { ok: true; key: string; sizeBytes: number } | { ok: false; why: WriteRefusal };

/**
 * PUT /files/{key} through a one-use write link (svc-bills-intake CS-B4, HR-BILL-14), for the stores tramp serves
 * itself (disk, postgres): the link must hold (signature, expiry), the bytes must be exactly the signed size and
 * type, and the key must hold nothing yet, so a used link never replaces a file. Only then are the bytes stored.
 */
export async function acceptWrite(
  links: Pick<LinkSigner, "checkWrite">,
  store: { has(key: string): Promise<boolean>; put(input: { key: string; bytes: Uint8Array; contentType: string }): Promise<void> },
  input: { url: string; bytes: Uint8Array; contentType: string },
): Promise<AcceptedWrite> {
  const link = links.checkWrite(input.url);
  if (!link.ok) return link;
  if (input.contentType.split(";")[0]?.trim().toLowerCase() !== link.contentType.toLowerCase()) return { ok: false, why: "type" };
  if (input.bytes.length !== link.sizeBytes) return { ok: false, why: "size" };
  if (await store.has(link.key)) return { ok: false, why: "used" };
  await store.put({ key: link.key, bytes: input.bytes, contentType: link.contentType });
  return { ok: true, key: link.key, sizeBytes: link.sizeBytes };
}
