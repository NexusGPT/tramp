/**
 * HR-BILL-14, docs/spec/bill-pay.md section 9, row "A large upload swaps its file":
 * "A 49 MB upload whose stored bytes differ from the sha256 given at start answers `invalid` on finish, and no bill
 * takes it." Section 6: startUpload (fileName, contentType, sizeBytes above 10 MB and at most 50 MB, sha256) answers
 * uploadId and a one-use signed link; finishUpload answers `received` after the store's size and hash check.
 *
 * Red on the stubs: startUpload answers 501 not_built.
 * Fails on a built service if: finish trusts the client's hash, or a bill accepts an upload that failed its check.
 * Positive control: an upload whose bytes match its sha256 is received.
 */
import { createHash } from "node:crypto";
import { expect } from "vitest";
import { call, done, hr, objects, refused, SEED, signInCamille } from "../kit.js";
import type { Rig, SignedIn } from "../kit.js";

const SIZE = 49 * 1024 * 1024;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function upload(rig: Rig, who: SignedIn, declared: Buffer, stored: Buffer): Promise<string> {
  const start = await call(rig, who, "startUpload", { body: { fileName: "scan-hr14.pdf", contentType: "application/pdf", sizeBytes: SIZE, sha256: sha(declared) } });
  done(start, "startUpload", "start a 49 MB upload");
  const uploadId = String(objects(start.body, (o) => typeof o.uploadId === "string")[0]?.uploadId ?? "");
  const link = String(objects(start.body, (o) => typeof o.url === "string")[0]?.url ?? "");
  expect(uploadId && link, `the start answer gives uploadId and a link: ${start.text.slice(0, 200)}`).toBeTruthy();
  const u = new URL(link, "http://tramp.local");
  const put = await rig.app.inject({ method: "PUT", url: `${u.pathname}${u.search}`, payload: stored, headers: { "content-type": "application/pdf" } });
  expect(put.statusCode, `the signed link takes the bytes in the test service: ${put.statusCode} ${put.body.slice(0, 200)}`).toBeLessThan(300);
  return uploadId;
}

hr("HR-BILL-14", "bill-pay.md", "A large upload swaps its file", ["startUpload", "finishUpload", "addBillDocument"], async (rig) => {
  const camille = await signInCamille(rig);
  const declared = Buffer.alloc(SIZE, 0x41);
  const swapped = Buffer.alloc(SIZE, 0x42);
  const bad = await upload(rig, camille, declared, swapped);
  refused(await call(rig, camille, "finishUpload", { params: { uploadId: bad } }), "invalid", "finish an upload whose bytes differ from its sha256");
  const take = await call(rig, camille, "addBillDocument", { params: { billId: SEED.bill.delvaux }, body: { file: { uploadId: bad }, role: "invoice" } });
  expect(take.status >= 400, `no bill takes the failed upload; the service answered ${take.status} ${take.text.slice(0, 200)}`).toBe(true);

  const good = await upload(rig, camille, declared, declared);
  done(await call(rig, camille, "finishUpload", { params: { uploadId: good } }), "finishUpload", "control: the matching upload is received");
});
