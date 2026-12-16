import { timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { ApiFailure } from "../../../ports/http.js";
import { SIGN_IN_LOCK_MINUTES, SIGN_IN_MAX_WRONG_CODES } from "../../../usecases/request-code.js";
import { setFormCode } from "../adapters/form-store.js";
import type { FormRow } from "../adapters/form-store.js";
import { clearLock, lockOf, setWrong } from "../adapters/form-lockout.js";
import { insertEvent } from "../adapters/supplier-events.js";
import { sha256 } from "../domain/basics.js";
import { instantAfterMinutes, isPast } from "../domain/dates.js";

/** The code's hash binds it to its form: the same six digits on another form hash differently. */
export function formCodeHash(formId: string, code: string): string {
  return sha256(`${formId}:${code}`);
}

/** The refusal of a locked form: `not_allowed`, with when to try again (C14). */
export function lockedFailure(lockedUntil: string, now: string): ApiFailure {
  const seconds = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - new Date(now).getTime()) / 1000));
  return new ApiFailure("not_allowed", `This form is locked after ${SIGN_IN_MAX_WRONG_CODES} wrong codes. Try again in ${Math.ceil(seconds / 60)} minutes.`, { retryAfterSeconds: seconds });
}

/**
 * The sign-in check of the supplier form (vendors.md SUP-25 and answerSupplierForm: "code when sign-in is on",
 * `not_allowed` on a wrong code, "lockout as C13"). The setting "Suppliers sign in to answer" has no store yet, so it
 * is ON for every form: no code, or a locked form, answers `not_allowed`. A wrong or expired code is counted; the
 * SIGN_IN_MAX_WRONG_CODES-th (C13) locks the form for SIGN_IN_LOCK_MINUTES (C14) and drops its code. A right code
 * starts the count again. Runs inside the caller's transaction, under the form's lock row.
 */
export async function requireFormCode(tx: pg.PoolClient, form: FormRow, code: string | undefined, now: string): Promise<void> {
  const lock = await lockOf(tx, form.id);
  if (lock.lockedUntil !== null && !isPast(lock.lockedUntil, now)) throw lockedFailure(lock.lockedUntil, now);
  if (code === undefined) throw new ApiFailure("not_allowed", "This form needs the code we sent to your email address: ask for it on the form.");
  const want = Buffer.from(formCodeHash(form.id, code));
  const live = form.codeSha256 !== null && form.codeExpiresAt !== null && !isPast(form.codeExpiresAt, now);
  if (live && form.codeSha256 !== null && form.codeSha256.length === want.length && timingSafeEqual(Buffer.from(form.codeSha256), want)) {
    await clearLock(tx, form.id);
    return;
  }
  const wrong = (lock.lockedUntil !== null ? 0 : lock.wrongCodes) + 1;
  if (wrong < SIGN_IN_MAX_WRONG_CODES) {
    await setWrong(tx, form.id, wrong, now, null);
    throw new ApiFailure("not_allowed", "This code is wrong or has expired.");
  }
  const lockedUntil = instantAfterMinutes(now, SIGN_IN_LOCK_MINUTES);
  await setWrong(tx, form.id, wrong, now, lockedUntil);
  await setFormCode(tx, form.id, null, null);
  await insertEvent(tx, { organisationId: form.organisationId, personId: null, action: "supplier_form.code_locked", recordId: form.id, at: now });
  throw lockedFailure(lockedUntil, now);
}

/**
 * Runs `work` only when the code holds. A wrong code's count and a lock are COMMITTED even though the call is
 * refused: the refusal is thrown after the transaction ends.
 */
export async function withFormCode<T>(pool: pg.Pool, form: FormRow, code: string | undefined, now: string, work: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let refusal: ApiFailure | null = null;
  try {
    await client.query("BEGIN");
    try {
      await requireFormCode(client, form, code, now);
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      refusal = error;
    }
    if (refusal !== null) {
      await client.query("COMMIT");
    } else {
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  throw refusal ?? new ApiFailure("internal", "the form code check ended without an answer");
}
