import { registerIntakeHandler } from "../intake/handlers.js";
import { handleBillMail } from "./intake/handle-bill-mail.js";

/**
 * SEAM: svc-intake's hand-over (extension.md EXT-22, server/src/areas/intake/handlers.ts). Its mailbox job reads every
 * intake address and hands each bills email to the handler registered for purpose `bills`: this part's. Registering
 * replaces svc-intake's own fallback (version 1's add-bill path). One function, called once per process (register.ts).
 */
let registered = false;

export function registerWithIntake(): void {
  if (registered) return;
  registered = true;
  registerIntakeHandler("bills", (input) => handleBillMail(input));
}
