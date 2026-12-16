import { defineRoute } from "../../app/route-contract";

/** Check the document (version 1, web): reached from a payment after an upload, and from the browser extension. No
 *  menu line: the Payments line stays active, because the address starts with /payments. */
export default defineRoute({
  path: "/payments/:movementId/documents/:documentId",
  screen: () => import("./CheckDocumentScreen"),
  title: "Check the document",
});
