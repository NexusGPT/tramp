/** The two refusals of the accounting port (port.ts re-exports them). */

/** A connector without this operation (spec section 6: "answers not_supported, shown as such on the screen"). */
export class NotSupported extends Error {
  readonly code = "not_supported";
  constructor(provider: string, operation: string) {
    super(`${provider} does not support ${operation}`);
    this.name = "NotSupported";
  }
}

/** The software answered with an error, or could not be reached: the item fails with this message. */
export class SoftwareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SoftwareError";
  }
}
