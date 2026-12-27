import type { TFunction } from "i18next";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { translator } from "@/test/translator";

const mocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  signIn: vi.fn(),
  magicLink: vi.fn(),
  verifyTotp: vi.fn(),
  verifyBackupCode: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  loadPage: vi.fn(),
  currentPath: vi.fn(() => "/auth/sign-in"),
  session: { get: vi.fn(), listen: vi.fn() },
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signUp: { email: mocks.signUp },
    signIn: { email: mocks.signIn, magicLink: mocks.magicLink },
    twoFactor: { verifyTotp: mocks.verifyTotp, verifyBackupCode: mocks.verifyBackupCode },
    $store: { atoms: { session: mocks.session } },
  },
}));
vi.mock("@/lib/browser-navigation", () => ({
  currentPath: mocks.currentPath,
  loadPage: mocks.loadPage,
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));

import {
  submitBackupCode,
  submitMagicLink,
  submitSignIn,
  submitSignUp,
  submitTotp,
} from "./auth-submissions";

let t: TFunction;
const navigate = vi.fn();
const queryClient = { invalidateQueries: vi.fn() };

const SIGN_UP = { name: "Ada", email: "ada@example.com", password: "Str0ng!pass" };
const CREDENTIALS = { email: "ada@example.com", password: "Str0ng!pass" };

// better-auth's client resolves to `{ data, error }` instead of throwing.
const failure = (error: Record<string, unknown>) => ({ data: null, error });
const success = (data: Record<string, unknown> = {}) => ({ data, error: null });

beforeAll(async () => {
  t = await translator("en");
});

type SessionState = { data: unknown; isRefetching: boolean };

const SIGNED_IN: SessionState = { data: { user: { id: "u1" } }, isRefetching: false };
const NO_SESSION: SessionState = { data: null, isRefetching: false };
const ASKING: SessionState = { data: null, isRefetching: true };

/**
 * better-auth's session store: empty until asked, then `afterRefetch`. `settle` gives the answer of
 * a request that was still open when `refetch` resolved.
 */
function sessionStore(afterRefetch: SessionState) {
  let state = NO_SESSION;
  const listeners = new Set<(next: SessionState) => void>();
  const refetch = vi.fn(async () => {
    state = afterRefetch;
  });
  mocks.session.get.mockImplementation(() => ({ ...state, refetch }));
  mocks.session.listen.mockImplementation((listener: (next: SessionState) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
  return {
    refetch,
    listeners,
    settle: (next: SessionState) => {
      state = next;
      for (const listener of listeners) {
        listener(next);
      }
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStore(SIGNED_IN);
});

describe("submitSignUp", () => {
  it.each([
    ["en", "This password has appeared in a data breach. Choose another password."],
    ["es", "Esta contraseña apareció en una filtración de datos. Elegí otra contraseña."],
  ] as const)("translates compromised passwords in %s", async (language, message) => {
    mocks.signUp.mockResolvedValue(
      failure({ status: 400, code: "PASSWORD_COMPROMISED", message: "Raw server text" }),
    );
    expect(
      await submitSignUp(SIGN_UP, "", { t: await translator(language), navigate, queryClient }),
    ).toBe(message);
    expect(mocks.toast.error).toHaveBeenCalledWith(message);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows the server error and does not navigate when the server answers 500", async () => {
    mocks.signUp.mockResolvedValue(
      failure({ status: 500, statusText: "Internal Server Error", message: "Customer rejected" }),
    );

    const error = await submitSignUp(SIGN_UP, "", { t, navigate, queryClient });

    expect(error).toBe("Customer rejected");
    expect(mocks.toast.error).toHaveBeenCalledWith("Customer rejected");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("translates a known error code into the visitor's language", async () => {
    mocks.signUp.mockResolvedValue(
      failure({ status: 422, code: "USER_ALREADY_EXISTS", message: "User already exists." }),
    );

    const error = await submitSignUp(SIGN_UP, "", {
      t: await translator("es"),
      navigate,
      queryClient,
    });

    expect(error).toBe("Ya existe una cuenta con este email. Iniciá sesión.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows a generic server message when a 500 carries nothing else", async () => {
    mocks.signUp.mockResolvedValue(failure({ status: 500, statusText: "Internal Server Error" }));

    const error = await submitSignUp(SIGN_UP, "", { t, navigate, queryClient });

    expect(error).toBe("Something went wrong on our side. Please try again in a moment.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("reports a request that throws instead of navigating", async () => {
    mocks.signUp.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await submitSignUp(SIGN_UP, "", { t, navigate, queryClient });

    expect(error).toBe("An unexpected error occurred. Please try again.");
    expect(mocks.toast.error).toHaveBeenCalledWith(error);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("confirms and goes where sign-up started when it succeeds", async () => {
    mocks.signUp.mockResolvedValue(success({ user: { id: "u1" } }));

    const error = await submitSignUp(SIGN_UP, "?next=%2Faccept-invitation%2Finv_1", {
      t,
      navigate,
      queryClient,
    });

    expect(error).toBeNull();
    expect(mocks.toast.success).toHaveBeenCalledWith("Account created successfully!");
    expect(navigate).toHaveBeenCalledWith("/accept-invitation/inv_1", { replace: true });
  });
});

describe("submitSignIn", () => {
  it("shows wrong credentials and does not navigate", async () => {
    mocks.signIn.mockResolvedValue(
      failure({
        status: 401,
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
      }),
    );

    const error = await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient });

    expect(error).toBe("Incorrect email or password.");
    expect(mocks.toast.error).toHaveBeenCalledWith("Incorrect email or password.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("goes to the post sign-in target on success", async () => {
    mocks.signIn.mockResolvedValue(success({ user: { id: "u1" } }));

    expect(await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient })).toBeNull();

    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("continues to the two-factor step when the server asks for it", async () => {
    mocks.signIn.mockResolvedValue(success({ twoFactorRedirect: true }));

    expect(await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient })).toBeNull();

    expect(navigate).toHaveBeenCalledWith("/auth/sign-in/two-factor");
  });
});

describe("submitTotp", () => {
  it("shows an invalid code and does not navigate", async () => {
    mocks.verifyTotp.mockResolvedValue(failure({ status: 401, code: "INVALID_TOTP_CODE" }));

    const error = await submitTotp("123456", "", { t, navigate, queryClient });

    expect(error).toBe("Invalid TOTP code. Please try again.");
    expect(mocks.toast.error).toHaveBeenCalledWith(error);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("navigates on a valid code", async () => {
    mocks.verifyTotp.mockResolvedValue(success());

    expect(await submitTotp("123456", "", { t, navigate, queryClient })).toBeNull();

    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });
});

describe("submitBackupCode", () => {
  it("retries without the dash and navigates when that works", async () => {
    mocks.verifyBackupCode
      .mockResolvedValueOnce(failure({ status: 401, code: "BACKUP_CODE_NOT_FOUND" }))
      .mockResolvedValueOnce(success());

    expect(await submitBackupCode("ABCDE-12345", "", { t, navigate, queryClient })).toBeNull();

    expect(mocks.verifyBackupCode).toHaveBeenNthCalledWith(1, { code: "ABCDE-12345" });
    expect(mocks.verifyBackupCode).toHaveBeenNthCalledWith(2, { code: "ABCDE12345" });
    expect(mocks.toast.error).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("shows the error and does not navigate when both attempts fail", async () => {
    mocks.verifyBackupCode.mockResolvedValue(
      failure({ status: 401, code: "BACKUP_CODE_NOT_FOUND" }),
    );

    const error = await submitBackupCode("ABCDE-12345", "", { t, navigate, queryClient });

    expect(error).toBe("Invalid backup code.");
    expect(mocks.toast.error).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("session-scoped data after authenticating", () => {
  // better-auth's client does not refetch the active organization after a
  // sign-in (better-auth #9710), and the cache holds the previous user's.
  it("refetches the cached queries once sign-up creates the session", async () => {
    mocks.signUp.mockResolvedValue(success({ user: { id: "u1" } }));

    await submitSignUp(SIGN_UP, "", { t, navigate, queryClient });

    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(1);
  });

  it("refetches the cached queries once sign-in creates the session", async () => {
    mocks.signIn.mockResolvedValue(success({ user: { id: "u1" } }));

    await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient });

    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(1);
  });

  it("waits for the second factor before refetching", async () => {
    mocks.signIn.mockResolvedValue(success({ twoFactorRedirect: true }));

    await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient });

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it("refetches after the second factor completes the session", async () => {
    mocks.verifyTotp.mockResolvedValue(success());
    await submitTotp("123456", "", { t, navigate, queryClient });
    mocks.verifyBackupCode.mockResolvedValue(success());
    await submitBackupCode("abcd-efgh", "", { t, navigate, queryClient });

    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it("leaves the cache alone when authentication fails", async () => {
    mocks.signIn.mockResolvedValue(failure({ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }));

    await submitSignIn(CREDENTIALS, "", { t, navigate, queryClient });

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });
});

describe.each([
  [
    "sign-up",
    mocks.signUp,
    (search: string) => submitSignUp(SIGN_UP, search, { t, navigate, queryClient }),
  ],
  [
    "sign-in",
    mocks.signIn,
    (search: string) => submitSignIn(CREDENTIALS, search, { t, navigate, queryClient }),
  ],
  [
    "TOTP",
    mocks.verifyTotp,
    (search: string) => submitTotp("123456", search, { t, navigate, queryClient }),
  ],
  [
    "backup code",
    mocks.verifyBackupCode,
    (search: string) => submitBackupCode("ABCDE-12345", search, { t, navigate, queryClient }),
  ],
] as const)("where %s goes once the session starts", (_name, call, submit) => {
  const NEXT = "/checkout-confirm?tier=pro&billingPeriod=yearly";
  const SEARCH = `?next=${encodeURIComponent(NEXT)}`;

  beforeEach(() => {
    call.mockResolvedValue(success({ user: { id: "u1" } }));
  });

  // A protected page opened before the UI has the session sends the person back to sign-in.
  it("waits for the session, also when better-auth replaces the request", async () => {
    const store = sessionStore(ASKING);

    const submitted = submit(SEARCH);
    await vi.waitFor(() => expect(store.listeners.size).toBe(1));
    store.settle(ASKING);
    expect(navigate).not.toHaveBeenCalled();
    store.settle(SIGNED_IN);

    expect(await submitted).toBeNull();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(NEXT, { replace: true });
    expect(store.listeners.size).toBe(0);
    expect(mocks.loadPage).not.toHaveBeenCalled();
  });

  it("opens next with a full page load when the session cannot be read", async () => {
    const store = sessionStore(NO_SESSION);

    expect(await submit(SEARCH)).toBeNull();

    expect(store.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.loadPage).toHaveBeenCalledExactlyOnceWith(NEXT);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["with a session", SIGNED_IN],
    ["without one", NO_SESSION],
  ])("leaves someone who left the form where they went, %s", async (_case, answer) => {
    sessionStore(answer);
    mocks.currentPath.mockReturnValueOnce("/auth/sign-in").mockReturnValueOnce("/pricing");

    expect(await submit(SEARCH)).toBeNull();

    expect(navigate).not.toHaveBeenCalled();
    expect(mocks.loadPage).not.toHaveBeenCalled();
  });

  it.each(["https://evil.example", "//evil.example", "/auth/sign-in"])(
    "goes home instead of %s",
    async (next) => {
      await submit(`?next=${encodeURIComponent(next)}`);
      expect(navigate).toHaveBeenCalledExactlyOnceWith("/", { replace: true });

      sessionStore(NO_SESSION);
      await submit(`?next=${encodeURIComponent(next)}`);
      expect(mocks.loadPage).toHaveBeenCalledExactlyOnceWith("/");
    },
  );
});

describe.each([
  ["TOTP", submitTotp, mocks.verifyTotp],
  ["backup code", submitBackupCode, mocks.verifyBackupCode],
] as const)("%s verification errors", (_name, submit, verify) => {
  it.each([
    ["INVALID_CODE", "Invalid TOTP code. Please try again."],
    ["INVALID_BACKUP_CODE", "Invalid backup code."],
    ["OTP_HAS_EXPIRED", "This code has expired. Enter a new code."],
    ["TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", "Too many attempts. Request a new code and try again."],
    ["FUTURE_ERROR", "An unexpected error occurred. Please try again."],
    [undefined, "An unexpected error occurred. Please try again."],
  ])("translates %s without exposing server text", async (code, message) => {
    verify.mockResolvedValue(failure({ code, message: "Raw server English" }));
    expect(await submit("ABCDE-12345", "", { t, navigate, queryClient })).toBe(message);
    expect(mocks.toast.error).toHaveBeenCalledWith(message);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("submitMagicLink", () => {
  const ORIGIN = "https://app.example.com";

  it("sends every link destination to the UI, keeping where sign-in started", async () => {
    mocks.magicLink.mockResolvedValue(success({ status: true }));

    const error = await submitMagicLink(
      "ada@example.com",
      { search: "?next=%2Faccept-invitation%2Finv_1", origin: ORIGIN },
      { t },
    );

    expect(error).toBeNull();
    expect(mocks.magicLink).toHaveBeenCalledWith({
      email: "ada@example.com",
      callbackURL: "https://app.example.com/accept-invitation/inv_1",
      newUserCallbackURL: "https://app.example.com/accept-invitation/inv_1",
      errorCallbackURL: "https://app.example.com/auth/magic-link?next=%2Faccept-invitation%2Finv_1",
    });
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("sends new and existing users home when sign-in started nowhere", async () => {
    mocks.magicLink.mockResolvedValue(success({ status: true }));

    await submitMagicLink("ada@example.com", { search: "", origin: ORIGIN }, { t });

    expect(mocks.magicLink).toHaveBeenCalledWith({
      email: "ada@example.com",
      callbackURL: "https://app.example.com/",
      newUserCallbackURL: "https://app.example.com/",
      errorCallbackURL: "https://app.example.com/auth/magic-link",
    });
  });

  it.each([
    ["en", "You've requested too many links for this email. Wait a few minutes and try again."],
    ["es", "Pediste demasiados links para este email. Esperá unos minutos y probá de nuevo."],
  ] as const)("in %s, explains the per-email limit", async (language, message) => {
    mocks.magicLink.mockResolvedValue(
      failure({
        status: 429,
        statusText: "Too Many Requests",
        code: "TOO_MANY_MAGIC_LINK_REQUESTS",
        message: "Too many magic links requested for this email. Try again later.",
      }),
    );

    const error = await submitMagicLink(
      "ada@example.com",
      { search: "", origin: ORIGIN },
      { t: await translator(language) },
    );

    expect(error).toBe(message);
    expect(mocks.toast.error).toHaveBeenCalledWith(message);
  });

  it("reports a request that throws", async () => {
    mocks.magicLink.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await submitMagicLink("ada@example.com", { search: "", origin: ORIGIN }, { t });

    expect(error).toBe("An unexpected error occurred. Please try again.");
  });
});
