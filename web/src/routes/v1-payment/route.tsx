import { defineRoute } from "../../app/route-contract";

/**
 * Version 1's Payment on the web (drawn: mockups/journeys/v1-payment-web.html). Reached by a link only: from a
 * report's drill list (REP-1.7), a workbook's cited cell (SHEET-1.6) or any list of payments.
 * A caller may pass the path above the title as `?trail=Books|Reports|Monthly close` (labels only).
 */
export default defineRoute({
  path: "/payments/:movementId",
  screen: () => import("./PaymentScreen"),
  title: "Payment",
});
