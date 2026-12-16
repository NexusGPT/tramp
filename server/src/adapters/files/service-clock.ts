import type { SignedFileLink } from "@tramp/contracts";
import { ApiFailure } from "../../ports/index.js";
import type { Clock, FilesPort } from "../../ports/index.js";
import { MAX_SIGNED_SECONDS } from "./keys.js";

/**
 * The time a file store signs and checks its links on: the machine's until the service hands it its clock
 * (app.ts calls useClock with ports.clock on a store createFilesPort built), then the SERVICE clock (TRAMP_TODAY, or
 * a test's), so a link's expiry and its check agree with every other date of the service (SYNC-HR-12). A store a
 * caller builds itself keeps the time it was given.
 */
export interface StoreTime {
  now(): Date;
  use(clock: Clock): void;
}
export function storeTime(start: () => Date = () => new Date()): StoreTime {
  let read = start;
  return {
    now: () => read(),
    use: (clock) => {
      read = () => new Date(Date.parse(clock.now()));
    },
  };
}

/** Adds getSignedLink to a store built on `time`: a link to a given expiry, counted on that time. */
export function withSignedLink<T extends Omit<FilesPort, "getSignedLink" | "useClock">>(port: T, time: Pick<StoreTime, "now">): T & Pick<FilesPort, "getSignedLink"> {
  const getSignedLink: FilesPort["getSignedLink"] = async ({ key, expiresAt, fileName, contentType }): Promise<SignedFileLink> => {
    const seconds = Math.ceil((Date.parse(expiresAt) - time.now().getTime()) / 1000);
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > MAX_SIGNED_SECONDS) {
      throw new ApiFailure("invalid", `a link expires 1 second to ${MAX_SIGNED_SECONDS} seconds after now on the service clock`, { fields: [{ path: "expiresAt", problem: "not ahead, or too far" }] });
    }
    return port.signedRead({ key, fileName: fileName ?? key.slice(key.lastIndexOf("/") + 1), contentType: contentType ?? "application/octet-stream", expiresInSeconds: seconds });
  };
  return Object.assign(port, { getSignedLink });
}
