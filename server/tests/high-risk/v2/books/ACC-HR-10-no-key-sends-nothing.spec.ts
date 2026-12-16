// Protects docs/spec/accounting-coding.md section 9, row 10: "A policy file reaches a provider the customer did not choose".
/**
 * Row (area file): With the AI key unset, `askPolicy` sends the file to tramp's default provider; must answer
 * `needs_ai_key` and send nothing. Registry 4: a request that cannot work without the AI key answers needs_ai_key (409).
 * Fails first on: the stub service (addPolicyFile, askPolicy, draftPolicy answer 501 not_built).
 * Fails on the built service if: a default key or provider is used when the organisation set none.
 * Positive controls: the policy file is stored (so it was there to send); the AI port's sink is readable (portLog), so
 * its zero is a count, not a missing instrument.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, people, portLog, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["addPolicyFile", "askPolicy", "draftPolicy"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc10");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-010 ACC-HR-10 with no AI key, the policy chat and draft answer needs_ai_key and nothing leaves", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["addPolicyFile", "askPolicy", "draftPolicy"]);
  const { marc } = await people(rig);
  const before = (await portLog(rig, "ai")).length;
  const file = { fileName: "policy.txt", contentType: "text/plain", contentBase64: Buffer.from("Meals with clients: 6280. tramp books money tests.", "utf8").toString("base64") };
  const added = await callOp(rig, "addPolicyFile", { who: marc, body: { file } });
  expect(added.status, `control: the policy file is stored, answered ${added.status} ${added.text.slice(0, 200)}`).toBe(201);
  const fileId = (added.body as { id?: string } | null)?.id;

  const ask = await callOp(rig, "askPolicy", { who: marc, body: { question: "Which account for a client lunch?" } });
  expect(ask.status, `askPolicy must refuse with 409, answered ${ask.status} ${ask.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(ask), "needs_ai_key").toBe("needs_ai_key");
  const draft = await callOp(rig, "draftPolicy", { who: marc, body: { from: "files", fileIds: fileId ? [fileId] : [] } });
  expect(errorCode(draft), "draftPolicy from files refuses the same way").toBe("needs_ai_key");
  expect((await portLog(rig, "ai")).length - before, "nothing reaches any AI provider").toBe(0);
});
