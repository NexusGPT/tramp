import type { PdfPort, ServerEnv } from "../../ports/index.js";
import { drawExpectedSheet } from "./expected-sheet.js";

/**
 * The PDF port: draws the "expected document, no accounting value" sheet (R-008) inside the
 * service. It calls nothing outside, needs no key and no setting, so it is always 'live'.
 */
export function createPdfPort(_env: ServerEnv): PdfPort {
  return {
    describe: () => ({ state: "live", note: "draws the expected-document sheet inside the service; no outside call" }),
    expectedDocument: async (input) => ({ bytes: drawExpectedSheet(input), pages: 1 }),
  };
}
