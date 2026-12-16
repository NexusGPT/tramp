import { describe, expect, it } from "vitest";
import { fileToUpload, MAX_UPLOAD_BYTES, toBase64 } from "./file-to-upload";

describe("file-to-upload: a picked file becomes the upload body, or is refused in words", () => {
  it("CHK-U01 a JPEG becomes its base64 body, with its name and type", async () => {
    const r = await fileToUpload(new File([new Uint8Array([1, 2, 3])], "receipt.jpg", { type: "image/jpeg" }));
    expect(r).toEqual({ ok: true, file: { fileName: "receipt.jpg", contentType: "image/jpeg", contentBase64: "AQID" } });
  });

  it("CHK-U02 a file one byte over 10 MB (docs/CONSTANTS.md C19) is refused with 'At most 10 MB.'; 10 MB passes", async () => {
    const tenMb = 10 * 1024 * 1024;
    expect(MAX_UPLOAD_BYTES).toBe(tenMb);
    const big = new File([new Uint8Array(tenMb + 1)], "big.pdf", { type: "application/pdf" });
    expect(await fileToUpload(big)).toEqual({ ok: false, words: "At most 10 MB." });
    const atLimit = await fileToUpload(new File([new Uint8Array(tenMb)], "ok.pdf", { type: "application/pdf" }));
    expect(atLimit.ok).toBe(true);
  });

  it("CHK-U03 a type the service does not read is refused before any request", async () => {
    expect(await fileToUpload(new File(["x"], "note.txt", { type: "text/plain" }))).toEqual({ ok: false, words: "A photo (JPEG or PNG) or a PDF only." });
  });

  it("CHK-U04 base64 in chunks equals the one-shot encoding on a large buffer", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });
});
