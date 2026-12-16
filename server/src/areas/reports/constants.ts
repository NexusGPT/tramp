/**
 * The constants of docs/spec/dashboards.md section 7 "Constants `[proposed]`", as this part uses them.
 * Each keeps the spec's name and default; the ledger row is docs/CONSTANTS.md's (the lead adds it at the merge).
 */
/** Characters of a dashboard or report name (screen width of a card title). */
export const REPORT_NAME_MAX = 80;
/** Measures per report (chart legibility). */
export const REPORT_MAX_MEASURES = 3;
/** Groupings per report, plus time (a sankey needs 2). */
export const REPORT_MAX_GROUPINGS = 2;
/** Groups shown; the run says `truncated` when more exist (chart legibility). */
export const REPORT_MAX_GROUPS_SHOWN = 50;
/** Rows downloaded at once; above, a run and a notice (browser memory). */
export const DOWNLOAD_MAX_ROWS = 50_000;
/** Recipients of one share. */
export const SHARE_MAX_RECIPIENTS = 50;
/** Days of an approval-performance range (Ramp's limit). */
export const APPROVAL_PERFORMANCE_MAX_DAYS = 366;
/** Shortest interval of an "every N hours" schedule. */
export const EXPORT_MIN_INTERVAL_HOURS = 1;
/** Minutes after which a processing run is `outcome_unavailable` (SFTP upload time). */
export const EXPORT_RUN_TIMEOUT_MINUTES = 30;
/** Message length of a scheduled export. */
export const EXPORT_MESSAGE_MAX = 1_000;
/** Seconds a signed file link of an export stays valid (notifications.md NOTICE_LINK_VALID_DAYS is the notice's own). */
export const EXPORT_LINK_SECONDS = 15 * 60;
/** Rows a drill answers at most; its count and sum cover every matching row. */
export const DRILL_MAX_ROWS = 500;
/** The time zone of every schedule and run (section 7 "Exports"). */
export const SCHEDULE_TIME_ZONE = "Europe/Brussels";
/** AP aging buckets, days past due (section 7 AP_AGING_BUCKETS). */
export const AP_AGING_BUCKETS = ["not_yet_due", "days_1_30", "days_31_60", "days_61_90", "over_90"] as const;
export type ApAgingBucket = (typeof AP_AGING_BUCKETS)[number];
