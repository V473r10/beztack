import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage, readAuthError } from "@/lib/auth-error-messages";
import { twoFactorErrorKey } from "@/lib/two-factor-errors";
import { getPostSignInTarget, MAGIC_LINK_PATH, withNext } from "@/lib/auth-redirect";
import { currentPath, loadPage } from "@/lib/browser-navigation";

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
  navigate: (to: string, options?: { replace?: boolean }) => void;
  queryClient: Pick<QueryClient, "invalidateQueries">;
};

type AuthResult = { data?: unknown; error?: unknown };

type SignUpValues = { name: string; email: string; password: string };
type SignInValues = { email: string; password: string };

const BACKUP_CODE_DASH = "-";

/** Runs one auth request and returns its result, turning a throw into an error result. */
async function request(call: () => Promise<unknown>): Promise<AuthResult> {
  try {
    return (await call()) as AuthResult;
  } catch {
    return { error: {} };
  }
}

/** The part of better-auth's session store read here; its own type is `any`. */
type SessionStore = {
  get: () => SessionState;
  listen: (listener: (state: SessionState) => void) => () => void;
};
type SessionState = { data: unknown; isRefetching: boolean; refetch: () => Promise<void> };

/**
 * Asks for the session and resolves once `useSession` has the answer: true when
 * there is a session, false when the request failed or found none.
 *
 * `refetch` alone is not enough. better-auth asks again by itself 10 ms after a
 * sign-in and aborts the request in flight, whose promise then resolves with no
 * session yet (better-auth 1.7.19, `client/proxy.mjs` and `client/session-atom.mjs`).
 */
async function refreshSession(): Promise<boolean> {
  const session = authClient.$store.atoms.session as SessionStore;
  await session.get().refetch();
  if (session.get().isRefetching) {
    await new Promise<void>((resolve) => {
      const stop = session.listen((state) => {
        if (!state.isRefetching) {
          stop();
          resolve();
        }
      });
    });
  }
  return Boolean(session.get().data);
}

/**
 * Called once a request has created the session; takes the person to `next`, or
 * home. What the app cached before (the Active organization above all) belongs
 * to the previous session, and better-auth's client does not refetch it after a
 * sign-in (better-auth #9710).
 *
 * It waits for the UI to have the session: before that, a protected page sends
 * the person back to sign-in. PublicRoute goes to the same place when it sees
 * the session, so both replace the auth page and their order does not matter.
 * Someone who left the form while it waited (Back, a link) stays where they went.
 */
async function sessionStarted(
  search: string,
  { navigate, queryClient }: SubmissionDeps,
): Promise<void> {
  queryClient.invalidateQueries();
  const target = getPostSignInTarget(search);
  const formPath = currentPath();
  const hasSession = await refreshSession();
  if (currentPath() !== formPath) {
    return;
  }
  if (hasSession) {
    navigate(target, { replace: true });
  } else {
    // Signed in, but the UI could not read the session: a fresh page asks again.
    loadPage(target);
  }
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
  const { t } = deps;
  const result = await request(() =>
    authClient.signUp.email({ name: values.name, email: values.email, password: values.password }),
  );
  if (readAuthError(result)) {
    return fail(t, result);
  }
  toast.success(t("notifications.account.created"));
  await sessionStarted(search, deps);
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
    toast.success(t("notifications.auth.signInSuccess"));
    await sessionStarted(search, deps);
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
  const { t } = deps;
  const result = await request(() => authClient.twoFactor.verifyTotp({ code }));
  if (readAuthError(result)) {
    return failTwoFactor(t, result);
  }
  toast.success(t("notifications.auth.signIn2FASuccess"));
  await sessionStarted(search, deps);
  return null;
}

export async function submitBackupCode(
  code: string,
  search: string,
  deps: SubmissionDeps,
): Promise<string | null> {
  const { t } = deps;
  // Try the dashed format first (as the API issues it), then without the dash.
  let result = await request(() => authClient.twoFactor.verifyBackupCode({ code }));
  if (readAuthError(result)) {
    const withoutDash = code.replace(BACKUP_CODE_DASH, "");
    result = await request(() => authClient.twoFactor.verifyBackupCode({ code: withoutDash }));
  }
  if (readAuthError(result)) {
    return failTwoFactor(t, result);
  }
  toast.success(t("notifications.auth.signInBackupSuccess"));
  await sessionStarted(search, deps);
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
