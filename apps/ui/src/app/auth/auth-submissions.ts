import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage, readAuthError } from "@/lib/auth-error-messages";
import { twoFactorErrorKey } from "@/lib/two-factor-errors";
import { getPostSignInTarget, withNext } from "@/lib/auth-redirect";

/**
 * Submissions of the auth forms (sign-up, sign-in, magic link, two-factor).
 *
 * The Better Auth client resolves to `{ data, error }` instead of throwing, so
 * each submission reads `error` explicitly. On failure it shows a translated
 * toast, does not navigate, and returns the message so the form can also show
 * it inline. On success it returns null.
 */

type SubmissionDeps = {
  t: TFunction;
  navigate: (to: string) => void;
  queryClient: Pick<QueryClient, "invalidateQueries">;
};

type AuthResult = { data?: unknown; error?: unknown };

type SignUpValues = { name: string; email: string; password: string };
type SignInValues = { email: string; password: string };

const BACKUP_CODE_DASH = "-";
const MAGIC_LINK_PATH = "/auth/magic-link";

/** Runs one auth request and returns its result, turning a throw into an error result. */
async function request(call: () => Promise<unknown>): Promise<AuthResult> {
  try {
    return (await call()) as AuthResult;
  } catch {
    return { error: {} };
  }
}

/**
 * Called once a request has created the session. What the app cached before
 * (the Active organization above all) belongs to the previous session, and
 * better-auth's client does not refetch it after a sign-in (better-auth #9710).
 */
function sessionStarted({ queryClient }: SubmissionDeps): void {
  queryClient.invalidateQueries();
}

function fail(t: TFunction, result: AuthResult, fallbackKey?: string): string {
  const message = getAuthErrorMessage(t, readAuthError(result) ?? {}, fallbackKey);
  toast.error(message);
  return message;
}

export async function submitSignUp(
  values: SignUpValues,
  search: string,
  deps: SubmissionDeps,
): Promise<string | null> {
  const { t, navigate } = deps;
  const result = await request(() =>
    authClient.signUp.email({ name: values.name, email: values.email, password: values.password }),
  );
  if (readAuthError(result)) {
    return fail(t, result);
  }
  sessionStarted(deps);
  toast.success(t("notifications.account.created"));
  // Back to where sign-up started (e.g. an invitation), or home.
  navigate(getPostSignInTarget(search));
  return null;
}

export async function submitSignIn(
  values: SignInValues,
  search: string,
  deps: SubmissionDeps,
): Promise<string | null> {
  const { t, navigate } = deps;
  const result = await request(() =>
    authClient.signIn.email({ email: values.email, password: values.password }),
  );
  if (readAuthError(result)) {
    return fail(t, result);
  }
  if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
    toast.success(t("notifications.auth.twoFactorRequired"));
    navigate(withNext("/auth/sign-in/two-factor", search));
  } else {
    sessionStarted(deps);
    toast.success(t("notifications.auth.signInSuccess"));
    navigate(getPostSignInTarget(search));
  }
  return null;
}

function failTwoFactor(t: TFunction, result: AuthResult): string {
  const message = t(twoFactorErrorKey(readAuthError(result)?.code));
  toast.error(message);
  return message;
}

export async function submitTotp(
  code: string,
  search: string,
  deps: SubmissionDeps,
): Promise<string | null> {
  const { t, navigate } = deps;
  const result = await request(() => authClient.twoFactor.verifyTotp({ code }));
  if (readAuthError(result)) {
    return failTwoFactor(t, result);
  }
  sessionStarted(deps);
  toast.success(t("notifications.auth.signIn2FASuccess"));
  navigate(getPostSignInTarget(search));
  return null;
}

export async function submitBackupCode(
  code: string,
  search: string,
  deps: SubmissionDeps,
): Promise<string | null> {
  const { t, navigate } = deps;
  // Try the dashed format first (as the API issues it), then without the dash.
  let result = await request(() => authClient.twoFactor.verifyBackupCode({ code }));
  if (readAuthError(result)) {
    const withoutDash = code.replace(BACKUP_CODE_DASH, "");
    result = await request(() => authClient.twoFactor.verifyBackupCode({ code: withoutDash }));
  }
  if (readAuthError(result)) {
    return failTwoFactor(t, result);
  }
  sessionStarted(deps);
  toast.success(t("notifications.auth.signInBackupSuccess"));
  navigate(getPostSignInTarget(search));
  return null;
}

/** Where the magic link request is made from: the page's `?next=` and the UI's origin. */
type MagicLinkContext = { search: string; origin: string };

/**
 * Asks the API to email a magic link. Every destination of the link is an
 * absolute URL on the UI (the link itself is verified on the API's host): the
 * sign-in target for existing and new users alike, and the magic link page for
 * errors, which keeps `?next=` so another link still leads there.
 */
export async function submitMagicLink(
  email: string,
  { search, origin }: MagicLinkContext,
  { t }: Pick<SubmissionDeps, "t">,
): Promise<string | null> {
  const callbackURL = `${origin}${getPostSignInTarget(search)}`;
  const result = await request(() =>
    authClient.signIn.magicLink({
      email,
      callbackURL,
      newUserCallbackURL: callbackURL,
      errorCallbackURL: `${origin}${withNext(MAGIC_LINK_PATH, search)}`,
    }),
  );
  if (readAuthError(result)) {
    return fail(t, result);
  }
  return null;
}
