/**
 * What `/magic-link/verify` sends back in `?error=` when it signs no one in.
 * better-auth sets most of these codes; `TWO_FACTOR_REQUIRED` is set by the
 * API (`MAGIC_LINK_TWO_FACTOR_ERROR`) for accounts with two-factor enabled.
 */

/** What the error page offers next. */
export type MagicLinkErrorAction = "request-again" | "sign-in-with-password";

export type MagicLinkError = {
  titleKey: string;
  messageKey: string;
  action: MagicLinkErrorAction;
};

const LINK_FAILED_TITLE = "auth.magicLink.error.title";

const ERRORS = new Map<string, MagicLinkError>([
  [
    "INVALID_TOKEN",
    {
      titleKey: LINK_FAILED_TITLE,
      messageKey: "auth.magicLink.errors.invalidToken",
      action: "request-again",
    },
  ],
  [
    "failed_to_create_user",
    {
      titleKey: LINK_FAILED_TITLE,
      messageKey: "auth.magicLink.errors.failedToCreateUser",
      action: "request-again",
    },
  ],
  // Another link would be refused the same way: the password sign-in asks for the code.
  // The link itself was fine, so the title says what the account needs instead.
  [
    "TWO_FACTOR_REQUIRED",
    {
      titleKey: "auth.magicLink.error.twoFactorTitle",
      messageKey: "auth.magicLink.errors.twoFactorRequired",
      action: "sign-in-with-password",
    },
  ],
  // Only with better-auth's `disableSignUp`: another link can't create the account either.
  [
    "new_user_signup_disabled",
    {
      titleKey: LINK_FAILED_TITLE,
      messageKey: "auth.magicLink.errors.newUserSignupDisabled",
      action: "sign-in-with-password",
    },
  ],
]);

const UNKNOWN_ERROR: MagicLinkError = {
  titleKey: LINK_FAILED_TITLE,
  messageKey: "auth.magicLink.errors.unknown",
  action: "request-again",
};

/** The title, message and next step for a `?error=` code; unknown codes get a generic one. */
export function magicLinkError(code: string): MagicLinkError {
  return ERRORS.get(code) ?? UNKNOWN_ERROR;
}
