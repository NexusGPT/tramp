/**
 * The named rules of expenses.md section 7, each with the row it comes from. `[proposed]` there unless stated.
 * One home per number: every file of this area reads it from here.
 */

/** EXP_RECEIPT_DATE_WINDOW: a receipt's date may be up to 5 days before the bank's date and 1 day after (spine 18). */
export const RECEIPT_DAYS_BEFORE = 5;
export const RECEIPT_DAYS_AFTER = 1;

/** EXP_RECEIPT_MATCH_OTHERS: search other employees' expenses when none of the sender's match (row 11). */
export const RECEIPT_MATCH_OTHERS = true;

/** EXP_MAX_UPLOAD_BYTES: 10 MB per file in the request (CONSTANTS C19). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** EXP_MEMO_SUGGESTIONS: at most 3 past memos offered (row 27). */
export const MEMO_SUGGESTIONS = 3;

/** EXP_AI_FILL_MIN_CONFIDENCE: 0.9; below it a value is a suggestion, never filled (spine 9). Proposals carry 0 to 100. */
export const AI_FILL_MIN_CONFIDENCE = 90;

/** EXP_CAMERA_ROLL_WINDOW_DAYS: photos taken within 1 day of the payment are proposed on the phone (row 14). */
export const CAMERA_ROLL_WINDOW_DAYS = 1;

/** EXP_MAX_ACTIVE_FLAGS: 35 flag rules per entity (row 61). */
export const MAX_ACTIVE_FLAGS = 35;

/** EXP_REMIND_EVERY_DAYS: CONSTANTS C7 (5 days between two reminders of one expense). */
export const REMIND_EVERY_DAYS = 5;

/** EXP_MANUAL_REMINDER_PER_DAY: one manual reminder per expense per day. */
export const MANUAL_REMINDER_PER_DAY = 1;

/** EXP_PAUSE_DAYS: a pause of 1, 3, 5 or 7 days (row 60). */
export const PAUSE_DAYS = [1, 3, 5, 7] as const;

/** EXP_DECLARATION_MAX: €75.00 per declaration (row 54; the figure has no legal source). */
export const DECLARATION_MAX_CENTS = 7500;

/** EXP_COMMENT_MAX_FILES: 5 files per comment (row 75). */
export const COMMENT_MAX_FILES = 5;

/** The most expenses one receipts ZIP holds: a larger list is refused, never cut (EXP-15). */
export const ZIP_MAX_EXPENSES = 2000;

/** EXP_RECEIPT_LINK_MINUTES: 60, the life of a signed receipt link (row 95). */
export const RECEIPT_LINK_MINUTES = 60;

/** The life of a notice's screen link: a screen link opens the app, which checks the session again. */
export const NOTICE_LINK_DAYS = 30;

/** The requirements of an entity with no published expense policy: "the default rule set cannot be deleted" (section 7). */
export const DEFAULT_REQUIREMENTS = ["receipt", "memo"] as const;

/** How far back the card run looks for card movements with no expense yet. */
export const CARD_LOOKBACK_DAYS = 90;

/** Words a bank puts before a card's last four digits in a movement's text. */
export const CARD_WORDS = /\b(?:card|carte|kaart|karte|cb|visa|mastercard|maestro)\b\D{0,8}(\d{4})\b|\*{2,}\s?(\d{4})\b/i;

/**
 * The words of a counterparty that place a payment in a spend category of a rule's condition ("Memo needed for meals",
 * "Hotel: at most €180 a night"), compared without case or accents. A category not listed here never matches; the
 * category of a coded expense (accounting-coding.md) replaces this when svc-coding offers it.
 */
export const CATEGORY_WORDS: Readonly<Record<string, readonly string[]>> = {
  meals: ["restaurant", "brasserie", "bistro", "cafe", "pizzeria", "snack", "cantine", "traiteur", "lunch", "diner", "burger", "sushi"],
  hotel: ["hotel", "ibis", "novotel", "marriott", "hilton", "b&b", "auberge", "motel"],
  fuel: ["shell", "esso", "total", "q8", "texaco", "lukoil", "station"],
  parking: ["parking", "interparking", "q-park", "indigo"],
  taxi: ["taxi", "uber", "bolt", "heetch"],
  train: ["sncb", "nmbs", "sncf", "eurostar", "thalys", "train"],
};
