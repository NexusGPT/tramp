/**
 * The constants of developer access (docs/spec/developer-platform.md section 7.5), each with its rule in
 * plain words. A number lives here once; the use cases import it.
 */

/** A program's own token lasts 10 days and has no refresh token. */
export const DEV_CLIENT_TOKEN_SECONDS = 864_000;
/** A token given by a person lasts one hour. */
export const DEV_USER_TOKEN_SECONDS = 3_600;
/** A sign-in code for an app works once, for 5 minutes. */
export const DEV_AUTH_CODE_SECONDS = 300;
/** A person's app link ends after 90 days without use. */
export const DEV_REFRESH_TOKEN_DAYS = 90;
/** A list gives 20 rows unless asked for 2 to 100. */
export const DEV_PAGE_SIZE = { default: 20, min: 2, max: 100 } as const;
/** The delivery log keeps 30 days. */
export const DEV_DELIVERY_LOG_DAYS = 30;
/** A subscription may add at most five headers. */
export const DEV_WEBHOOK_HEADERS_MAX = 5;

/** An app's name: 3 to 60 characters (section 4.1, Create app). */
export const DEV_APP_NAME = { min: 3, max: 60 } as const;
/** The last characters of a client secret the app page shows (DEV-01: `•••• 7Q2c`). */
export const SECRET_HINT_LENGTH = 4;

/** Token prefixes (DEV-12): a secret scanner finds a tramp token by its first characters. */
export const TOKEN_PREFIX = {
  orgToken: "tramp_org_tok_",
  userToken: "tramp_user_tok_",
  orgJwt: "tramp_org_jwt_",
  userJwt: "tramp_user_jwt_",
  refresh: "tramp_refresh_",
} as const;
/** A client secret's own prefix, so a scanner tells it from a token. */
export const CLIENT_SECRET_PREFIX = "tramp_sec_";
/** A client id's prefix (section 5.1 example: `tramp_cli_7f2a9c`). */
export const CLIENT_ID_PREFIX = "tramp_cli_";

/** The grant types an app may ask for (section 5.1). */
export const GRANT_TYPES = ["client_credentials", "authorization_code", "jwt_bearer"] as const;
export type GrantType = (typeof GRANT_TYPES)[number];

/** The states of an app (section 4.1). */
export const APP_STATES = ["draft", "waiting_approval", "active", "paused", "terminated"] as const;
export type AppState = (typeof APP_STATES)[number];
