/** Constants of notifications.md section 7 used by this part (docs/CONSTANTS.md is the contract seat's to update). */
export const NOTICE_MAX_ATTEMPTS = 3;
/** Minutes to wait before the 2nd and 3rd attempt of a failed delivery. */
export const NOTICE_RETRY_AFTER_MINUTES: readonly number[] = [1, 5, 30];
export const REMIND_MIN_INTERVAL_HOURS = 24;
export const NOTICE_LINK_VALID_DAYS = 7;
export const SLACK_SIGNATURE_MAX_AGE_SECONDS = 300;
/** Notices per page of GET /v1/notices. */
export const NOTICES_PAGE = 50;
