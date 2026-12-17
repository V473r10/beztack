import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AuthConfigDeps, createAuth, shouldExposeAuthReference } from "./auth-config";

/**
 * Runs the real better-auth config (`createAuth`, the same factory `auth.ts`
 * uses) on better-auth's in-memory adapter. Only the database and the email
 * sender are swapped, so a misplaced hook or a missing admin role fails here.
 */

const PASSWORD = "correct-horse-battery-staple";
const OPERATOR_EMAIL = "operator@example.test";

type MemoryDb = Record<string, Record<string, unknown>[]>;

function createMemoryDb(): MemoryDb {
  return {
    user: [],
    session: [],
    account: [],
    verification: [],
    twoFactor: [],
    organization: [],
    member: [],
    invitation: [],
    team: [],
    teamMember: [],
  };
}

function setup(overrides: Partial<AuthConfigDeps> & { db?: MemoryDb } = {}) {
  const db = overrides.db ?? createMemoryDb();
  const sendEmail = vi.fn(async () => undefined);
  const auth = createAuth({
    database: memoryAdapter(db),
    appName: "beztack-test",
    appUrl: "https://app.example.test",
    corsOrigins: "https://admin.example.test",
    appAdminEmails: [OPERATOR_EMAIL],
    sendEmail,
    ...overrides,
  });
  return { auth, db, sendEmail };
}

type TestAuth = ReturnType<typeof setup>["auth"];

async function signUp(auth: TestAuth, email: string) {
  await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: email.split("@")[0] } });
}

/** Sign in and return request headers carrying the session cookie. */
async function signIn(auth: TestAuth, email: string): Promise<Headers> {
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
  return new Headers({ cookie });
}

async function findRole(auth: TestAuth, email: string): Promise<unknown> {
  const context = await auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email);
  return (found?.user as { role?: unknown } | undefined)?.role;
}

async function setRole(auth: TestAuth, email: string, role: string): Promise<void> {
  const context = await auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email);
  if (!found) {
    throw new Error(`no user ${email}`);
  }
  await context.internalAdapter.updateUser(found.user.id, { role });
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise;
    return 200;
  } catch (error) {
    return (error as { statusCode?: number }).statusCode ?? 500;
  }
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response("ABCDE:0", {
          headers: { "content-type": "text/plain" },
        }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("compromised passwords", () => {
  it("rejects a compromised password reset without consuming the reset token", async () => {
    const { auth, db } = setup();
    const { user } = await auth.api.signUpEmail({
      body: {
        email: "reset@example.test",
        name: "Visitor",
        password: PASSWORD,
      },
    });
    // Arrange a valid reset link at the database boundary; email delivery is outside this test.
    db.verification.push({
      id: "reset-verification",
      identifier: "reset-password:reset-token",
      value: user.id,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:42")),
    );
    await expect(
      auth.api.resetPassword({
        body: {
          token: "reset-token",
          newPassword: "password",
        },
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_COMPROMISED" } });
    await expect(
      auth.api.resetPassword({
        body: {
          token: "reset-token",
          newPassword: PASSWORD,
        },
      }),
    ).resolves.toEqual({ status: true });
  });

  it("rejects a compromised password change and keeps the previous password usable", async () => {
    const { auth } = setup();
    await signUp(auth, "change@example.test");
    const headers = await signIn(auth, "change@example.test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:42")),
    );

    await expect(
      auth.api.changePassword({
        headers,
        body: {
          currentPassword: PASSWORD,
          newPassword: "password",
        },
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_COMPROMISED" } });
    await expect(signIn(auth, "change@example.test")).resolves.toBeInstanceOf(Headers);
  });

  it("rejects a leaked password using only the SHA-1 prefix", async () => {
    // SHA-1 of password: 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8.
    const fetchMock = vi.fn(
      async () =>
        new Response(
          "1E4C9B93F3F0682250B6CF8331B7EE68FD8:42\r\n00000000000000000000000000000000000:0",
          { headers: { "content-type": "text/plain" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { auth } = setup();

    await expect(
      auth.api.signUpEmail({
        body: {
          email: "leaked@example.test",
          name: "Visitor",
          password: "password",
        },
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_COMPROMISED" } });
    expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toBe(
      "https://api.pwnedpasswords.com/range/5BAA6",
    );
  });
});

describe("better-auth config", () => {
  it("sends the welcome email after sign-up (the hook runs)", async () => {
    const { auth, sendEmail } = setup();

    await signUp(auth, "new@example.test");

    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ type: "welcome", to: "new@example.test" }),
    );
  });

  it("promotes an allowlisted operator to sudo on sign-up", async () => {
    const { auth } = setup();

    await signUp(auth, OPERATOR_EMAIL);

    expect(await findRole(auth, OPERATOR_EMAIL)).toBe("sudo");
  });

  it("promotes an existing user on sign-in once their email is allowlisted", async () => {
    const db = createMemoryDb();
    const before = setup({ db, appAdminEmails: [] });
    await signUp(before.auth, OPERATOR_EMAIL);
    expect(await findRole(before.auth, OPERATOR_EMAIL)).not.toBe("sudo");

    const after = setup({ db });
    await signIn(after.auth, OPERATOR_EMAIL);

    expect(await findRole(after.auth, OPERATOR_EMAIL)).toBe("sudo");
  });

  it("does not promote a user whose email is not allowlisted", async () => {
    const { auth } = setup();

    await signUp(auth, "someone@example.test");
    await signIn(auth, "someone@example.test");

    expect(await findRole(auth, "someone@example.test")).toBe("user");
  });

  it("lets an App admin (sudo + allowlisted) call better-auth admin endpoints", async () => {
    const { auth } = setup();
    await signUp(auth, OPERATOR_EMAIL);
    const headers = await signIn(auth, OPERATOR_EMAIL);

    expect(await statusOf(auth.api.listUsers({ query: {}, headers }))).toBe(200);
  });

  it("rejects sudo without an allowlisted email on admin endpoints", async () => {
    const { auth } = setup();
    await signUp(auth, "impostor@example.test");
    await setRole(auth, "impostor@example.test", "sudo");
    const headers = await signIn(auth, "impostor@example.test");

    expect(await statusOf(auth.api.listUsers({ query: {}, headers }))).toBe(403);
  });

  it("rejects a regular user on admin endpoints", async () => {
    const { auth } = setup();
    await signUp(auth, "someone@example.test");
    const headers = await signIn(auth, "someone@example.test");

    expect(await statusOf(auth.api.listUsers({ query: {}, headers }))).toBe(403);
  });

  it("builds invitation links from APP_URL", async () => {
    const { auth, sendEmail } = setup({ appUrl: "https://app.example.test/" });
    await signUp(auth, "owner@example.test");
    const headers = await signIn(auth, "owner@example.test");
    const organization = await auth.api.createOrganization({
      body: { name: "Acme", slug: "acme" },
      headers,
    });

    await auth.api.createInvitation({
      body: { email: "guest@example.test", role: "member", organizationId: organization?.id },
      headers,
    });

    const invitation = sendEmail.mock.calls
      .map(([props]) => props as { type: string; data: { invitationUrl?: string } })
      .find((props) => props.type === "organization-invitation");
    expect(invitation?.data.invitationUrl).toMatch(
      /^https:\/\/app\.example\.test\/accept-invitation\/[^/]+$/,
    );
  });

  it("trusts CORS_ORIGINS plus the origin of APP_URL", async () => {
    const { auth } = setup();

    const { trustedOrigins } = await auth.$context;

    expect(trustedOrigins).toEqual(
      expect.arrayContaining(["https://app.example.test", "https://admin.example.test"]),
    );
  });

  it.each([
    ["https://app.example.test", true],
    ["http://localhost:5173", false],
  ])("marks the session cookie secure from the APP_URL protocol (%s)", async (appUrl, secure) => {
    const { auth } = setup({ appUrl });
    await signUp(auth, "someone@example.test");

    const { headers } = await auth.api.signInEmail({
      body: { email: "someone@example.test", password: PASSWORD },
      returnHeaders: true,
    });
    const sessionCookie = headers.getSetCookie().find((entry) => entry.includes("session_token"));

    expect(sessionCookie).toBeDefined();
    expect(/;\s*Secure/i.test(sessionCookie ?? "")).toBe(secure);
  });
});

describe("auth reference environment rule", () => {
  it.each([
    ["production", false],
    ["development", true],
    ["test", true],
    ["staging", true],
    ["", true],
    [undefined, true],
  ])("exposes the reference for NODE_ENV=%s: %s", (nodeEnv, expected) => {
    expect(shouldExposeAuthReference(nodeEnv)).toBe(expected);
  });
});

describe("auth OpenAPI routes", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["development", 200],
    ["test", 200],
    ["production", 404],
  ])("serves OpenAPI only outside production (%s)", async (nodeEnv, status) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    const { auth } = setup();

    if (status === 200) {
      expect(auth.api).toHaveProperty("generateOpenAPISchema");
      expect(auth.api).toHaveProperty("openAPIReference");
    } else {
      expect(auth.api).not.toHaveProperty("generateOpenAPISchema");
      expect(auth.api).not.toHaveProperty("openAPIReference");
    }

    for (const path of ["/reference", "/open-api/generate-schema"]) {
      const response = await auth.handler(new Request(`https://app.example.test/api/auth${path}`));
      expect(response.status).toBe(status);
      if (status === 200 && path === "/reference") {
        expect(response.headers.get("content-type")).toContain("text/html");
        expect(await response.text()).toContain("api-reference");
      }
      if (status === 200 && path === "/open-api/generate-schema") {
        expect(await response.json()).toHaveProperty("paths./sign-in/email");
      }
    }
  });
});

describe("magic link sign-in", () => {
  it("emails a verification URL through the configured sender", async () => {
    const { auth, sendEmail } = setup();
    const response = await auth.handler(
      new Request("https://app.example.test/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://app.example.test" },
        body: JSON.stringify({ email: "magic@example.test" }),
      }),
    );
    expect(response.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledWith({
      type: "magic-link",
      to: "magic@example.test",
      data: { loginUrl: expect.stringMatching(/\/api\/auth\/magic-link\/verify\?token=.+/) },
    });
  });
});

describe("magic link verification", () => {
  afterEach(() => vi.useRealTimers());

  async function requestLink(
    auth: TestAuth,
    sendEmail: ReturnType<typeof setup>["sendEmail"],
    address = "magic@example.test",
    extra: Record<string, string> = {},
  ) {
    await auth.handler(
      new Request("https://app.example.test/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://app.example.test" },
        body: JSON.stringify({ email: address, ...extra }),
      }),
    );
    const sent = sendEmail.mock.calls.map(
      (call) => (call as unknown[])[0] as { type: string; to: string; data: { loginUrl: string } },
    );
    const email = sent.findLast((entry) => entry.type === "magic-link" && entry.to === address);
    if (!email) {
      throw new Error(`no magic link sent to ${address}`);
    }
    return email.data.loginUrl;
  }

  function welcomeEmailsTo(sendEmail: ReturnType<typeof setup>["sendEmail"], address: string) {
    return sendEmail.mock.calls.filter((call) => {
      const email = (call as unknown[])[0] as { type: string; to: string };
      return email.type === "welcome" && email.to === address;
    }).length;
  }

  it("sends the welcome email when the link creates the user", async () => {
    const { auth, sendEmail } = setup();
    const url = await requestLink(auth, sendEmail);
    expect(welcomeEmailsTo(sendEmail, "magic@example.test")).toBe(0);
    await auth.handler(new Request(url));
    expect(welcomeEmailsTo(sendEmail, "magic@example.test")).toBe(1);
  });

  it("does not send the welcome email again to an existing user", async () => {
    const { auth, sendEmail } = setup();
    await signUp(auth, "magic@example.test");
    const url = await requestLink(auth, sendEmail);
    await auth.handler(new Request(url));
    expect(welcomeEmailsTo(sendEmail, "magic@example.test")).toBe(1);
  });

  // Account pre-hijack: someone signs up with a password for an address they
  // do not own (sign-up needs no verification). When the owner later proves
  // the address by magic link, better-auth must drop that password and every
  // older session. Guards against a better-auth upgrade losing this.
  it("revokes the password and sessions of an unverified account it signs in to", async () => {
    const { auth, sendEmail } = setup();
    await signUp(auth, "magic@example.test");
    const squatterHeaders = await signIn(auth, "magic@example.test");
    expect((await auth.api.getSession({ headers: squatterHeaders }))?.user.emailVerified).toBe(
      false,
    );

    const url = await requestLink(auth, sendEmail);
    const verified = await auth.handler(new Request(url));
    expect(verified.headers.get("location")).not.toContain("error=");
    const cookie = verified.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    const owner = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(owner?.user.emailVerified).toBe(true);

    expect(await auth.api.getSession({ headers: squatterHeaders })).toBeNull();
    expect(await statusOf(signIn(auth, "magic@example.test"))).toBe(401);
  });

  it("creates a usable session and rejects reuse", async () => {
    const { auth, sendEmail } = setup();
    const url = await requestLink(auth, sendEmail);
    const verified = await auth.handler(new Request(url));
    expect(verified.status).toBe(302);
    expect(verified.headers.get("location")).not.toContain("error=");
    const cookie = verified.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.email).toBe("magic@example.test");

    const reused = await auth.handler(new Request(url));
    expect(reused.headers.get("location")).toContain("error=INVALID_TOKEN");
    expect(reused.headers.get("set-cookie")).toBeNull();
  });

  it("stores only a hash of the token, and the link still signs in", async () => {
    const { auth, db, sendEmail } = setup();
    const url = await requestLink(auth, sendEmail);
    const token = new URL(url).searchParams.get("token") ?? "";
    expect(token).not.toBe("");

    const rows = db.verification.filter((row) => String(row.identifier).startsWith("magic-link:"));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);

    const verified = await auth.handler(new Request(url));
    expect(verified.headers.get("location")).not.toContain("error=");
    expect(verified.headers.get("set-cookie")).toContain("session_token");
  });

  // better-auth's twoFactor plugin only asks for the second factor after the
  // password sign-ins, so a magic link must not hand out a session on its own.
  it.each([
    ["the error callback", { errorCallbackURL: "/sign-in/failed" }, "/sign-in/failed?"],
    ["the callback when no error callback is given", {}, "https://app.example.test/?"],
  ])(
    "refuses a user with two-factor enabled and redirects to %s",
    async (_label, extra, target) => {
      const { auth, db, sendEmail } = setup();
      await signUp(auth, "magic@example.test");
      const context = await auth.$context;
      const found = await context.internalAdapter.findUserByEmail("magic@example.test");
      await context.internalAdapter.updateUser(found?.user.id ?? "", {
        emailVerified: true,
        twoFactorEnabled: true,
      });
      const sessionsBefore = db.session.length;

      const url = await requestLink(auth, sendEmail, "magic@example.test", extra);
      const verified = await auth.handler(new Request(url));

      expect(verified.status).toBe(302);
      const location = verified.headers.get("location") ?? "";
      expect(location).toContain(target);
      expect(new URL(location, "https://app.example.test").searchParams.get("error")).toBe(
        "TWO_FACTOR_REQUIRED",
      );
      expect(verified.headers.get("set-cookie")).toBeNull();
      expect(db.session).toHaveLength(sessionsBefore);
    },
  );

  it.each([
    [899, false],
    [901, true],
  ])("expires after 15 minutes (%s seconds)", async (seconds, expired) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { auth, sendEmail } = setup();
    const url = await requestLink(auth, sendEmail);
    vi.setSystemTime(Date.now() + seconds * 1000);
    const response = await auth.handler(new Request(url));
    if (expired) {
      expect(response.headers.get("location")).toContain("error=INVALID_TOKEN");
      expect(response.headers.get("set-cookie")).toBeNull();
    } else {
      expect(response.headers.get("location")).not.toContain("error=");
      expect(response.headers.get("set-cookie")).toContain("session_token");
    }
  });
});

describe("magic link requests per email", () => {
  afterEach(() => vi.useRealTimers());

  function requestStatus(auth: TestAuth, email: string): Promise<number> {
    return auth
      .handler(
        new Request("https://app.example.test/api/auth/sign-in/magic-link", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://app.example.test" },
          body: JSON.stringify({ email }),
        }),
      )
      .then((response) => response.status);
  }

  function linksSentTo(sendEmail: ReturnType<typeof setup>["sendEmail"], address: string) {
    return sendEmail.mock.calls.filter((call) => {
      const email = (call as unknown[])[0] as { type: string; to: string };
      return email.type === "magic-link" && email.to === address;
    }).length;
  }

  it.each([
    ["an unknown email", false],
    ["a registered email", true],
  ])("answers 429 to the fourth request in 15 minutes for %s", async (_label, registered) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { auth, sendEmail } = setup();
    if (registered) {
      await signUp(auth, "magic@example.test");
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await requestStatus(auth, "magic@example.test")).toBe(200);
      vi.setSystemTime(Date.now() + 60_000);
    }
    expect(await requestStatus(auth, "magic@example.test")).toBe(429);
    expect(await requestStatus(auth, "MAGIC@example.test")).toBe(429);
    expect(linksSentTo(sendEmail, "magic@example.test")).toBe(3);

    // The first request leaves the window 15 minutes after it was made.
    vi.setSystemTime(Date.now() + 13 * 60_000);
    expect(await requestStatus(auth, "magic@example.test")).toBe(200);
    expect(linksSentTo(sendEmail, "magic@example.test")).toBe(4);
  });

  it("does not let one email's limit affect another", async () => {
    const { auth, sendEmail } = setup();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await requestStatus(auth, "first@example.test");
    }
    expect(await requestStatus(auth, "first@example.test")).toBe(429);

    expect(await requestStatus(auth, "second@example.test")).toBe(200);
    expect(linksSentTo(sendEmail, "second@example.test")).toBe(1);
  });

  it("keeps the count in the database, shared by every instance", async () => {
    const db = createMemoryDb();
    const first = setup({ db });
    const second = setup({ db });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await requestStatus(first.auth, "magic@example.test");
    }

    expect(await requestStatus(second.auth, "magic@example.test")).toBe(429);
    expect(second.sendEmail).not.toHaveBeenCalled();
  });
});

/** One browser: retain untouched cookies and apply replacements/deletions. */
function browser(auth: TestAuth) {
  const cookies = new Map<string, string>();
  return async (path: string, body?: Record<string, unknown>) => {
    const response = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    for (const entry of response.headers.getSetCookie()) {
      const pair = entry.split(";")[0];
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (/;\s*max-age=0(?:;|$)/i.test(entry) || !value) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }
    expect(response.status).toBe(200);
    return response.json();
  };
}

describe("multiple sessions in one browser", () => {
  it("lists two logins, switches the active account and revokes only the other session", async () => {
    const { auth } = setup();
    await signUp(auth, "first@example.test");
    await signUp(auth, "second@example.test");
    const request = browser(auth);

    await request("/sign-in/email", { email: "first@example.test", password: PASSWORD });
    await request("/sign-in/email", { email: "second@example.test", password: PASSWORD });
    const sessions = await request("/multi-session/list-device-sessions");
    expect(sessions).toHaveLength(2);
    expect(sessions.map((item: { user: { email: string } }) => item.user.email).sort()).toEqual([
      "first@example.test",
      "second@example.test",
    ]);
    expect((await request("/get-session")).user.email).toBe("second@example.test");

    const first = sessions.find(
      (item: { user: { email: string } }) => item.user.email === "first@example.test",
    );
    const second = sessions.find(
      (item: { user: { email: string } }) => item.user.email === "second@example.test",
    );
    await request("/multi-session/set-active", { sessionToken: first.session.token });
    expect((await request("/get-session")).user.email).toBe("first@example.test");

    await request("/multi-session/revoke", { sessionToken: second.session.token });
    const remaining = await request("/multi-session/list-device-sessions");
    expect(remaining).toHaveLength(1);
    expect(remaining[0].session.token).toBe(first.session.token);
    expect((await request("/get-session")).user.email).toBe("first@example.test");
  });
});

describe("device session limits and sign-out", () => {
  it("remembers at most five accounts in the browser", async () => {
    const { auth } = setup();
    const request = browser(auth);
    for (let index = 1; index <= 6; index += 1) {
      const email = `account${index}@example.test`;
      await signUp(auth, email);
      await request("/sign-in/email", { email, password: PASSWORD });
    }
    const sessions = await request("/multi-session/list-device-sessions");
    expect(sessions).toHaveLength(5);
    expect(sessions.map((item: { user: { email: string } }) => item.user.email).sort()).toEqual([
      "account1@example.test",
      "account2@example.test",
      "account3@example.test",
      "account4@example.test",
      "account5@example.test",
    ]);
  });

  it("signs out and removes all remembered device sessions", async () => {
    const { auth } = setup();
    const request = browser(auth);
    for (const email of ["first@example.test", "second@example.test"]) {
      await signUp(auth, email);
      await request("/sign-in/email", { email, password: PASSWORD });
    }
    expect(await request("/multi-session/list-device-sessions")).toHaveLength(2);

    await request("/sign-out", {});

    expect(await request("/get-session")).toBeNull();
    expect(await request("/multi-session/list-device-sessions")).toEqual([]);
  });
});

/**
 * Every better-auth endpoint, sorted into those that can hand out a session
 * and those that cannot. better-auth's twoFactor plugin only guards the
 * password sign-ins, so a plugin that adds another way in (magic link,
 * passkeys, OAuth) silently skips the second factor. A new endpoint fails
 * this test until someone records how it treats two-factor users.
 */
const SESSION_ENDPOINTS: Record<string, string> = {
  "/admin/impersonate-user": "an App admin, already signed in, acts as the user",
  "/admin/stop-impersonating": "puts back the admin session this browser already holds",
  "/callback/:id":
    "OAuth, off while `socialProviders` is empty: decide two-factor before adding a provider",
  "/change-password": "reissues the session of a user who is already signed in",
  "/magic-link/verify": "refused for two-factor users with TWO_FACTOR_REQUIRED (BZ-169)",
  "/multi-session/set-active": "switches between sessions this browser already holds",
  "/sign-in/email": "the twoFactor plugin asks for the second factor (test below)",
  "/sign-in/social":
    "OAuth, off while `socialProviders` is empty: decide two-factor before adding a provider",
  "/sign-up/email": "creates a new user, who has no second factor yet",
  "/two-factor/disable": "reissues the session of a user who is already signed in",
  "/two-factor/verify-backup-code": "is the second factor",
  "/two-factor/verify-otp": "is the second factor",
  "/two-factor/verify-totp": "is the second factor",
  "/verify-email": "signs in only with `autoSignInAfterVerification`, which is off",
};

const NO_SESSION_ENDPOINTS = [
  "/account-info",
  "/admin/ban-user",
  "/admin/create-user",
  "/admin/get-user",
  "/admin/has-permission",
  "/admin/list-user-sessions",
  "/admin/list-users",
  "/admin/remove-user",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/set-role",
  "/admin/set-user-password",
  "/admin/unban-user",
  "/admin/update-user",
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/get-session",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/multi-session/list-device-sessions",
  "/multi-session/revoke",
  "/ok",
  "/open-api/generate-schema",
  "/organization/accept-invitation",
  "/organization/add-team-member",
  "/organization/cancel-invitation",
  "/organization/check-slug",
  "/organization/create",
  "/organization/create-team",
  "/organization/delete",
  "/organization/get-active-member",
  "/organization/get-active-member-role",
  "/organization/get-full-organization",
  "/organization/get-invitation",
  "/organization/get-organization",
  "/organization/has-permission",
  "/organization/invite-member",
  "/organization/leave",
  "/organization/list",
  "/organization/list-invitations",
  "/organization/list-members",
  "/organization/list-team-members",
  "/organization/list-teams",
  "/organization/list-user-invitations",
  "/organization/list-user-teams",
  "/organization/reject-invitation",
  "/organization/remove-member",
  "/organization/remove-team",
  "/organization/remove-team-member",
  "/organization/set-active",
  "/organization/set-active-team",
  "/organization/update",
  "/organization/update-member-role",
  "/organization/update-team",
  "/reference",
  "/refresh-token",
  "/request-password-reset",
  "/reset-password",
  "/reset-password/:token",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/magic-link",
  "/sign-out",
  // Reissues the session only for the `otp` method or with
  // `skipVerificationOnEnable`; Beztack configures neither.
  "/two-factor/enable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/two-factor/send-otp",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-password",
];

describe("sign-in endpoints and two-factor", () => {
  it("classifies every endpoint as session-creating or not", () => {
    const { auth } = setup();
    const paths = Object.values(auth.api as unknown as Record<string, { path?: string }>)
      .map((endpoint) => endpoint.path)
      .filter((path): path is string => typeof path === "string");
    const classified = [...Object.keys(SESSION_ENDPOINTS), ...NO_SESSION_ENDPOINTS];

    expect(new Set(classified).size).toBe(classified.length);
    expect([...new Set(paths)].sort()).toEqual([...classified].sort());
  });

  it("asks a two-factor user for the second factor after the password", async () => {
    const { auth, db } = setup();
    await signUp(auth, "guarded@example.test");
    const context = await auth.$context;
    const found = await context.internalAdapter.findUserByEmail("guarded@example.test");
    await context.internalAdapter.updateUser(found?.user.id ?? "", { twoFactorEnabled: true });
    const sessionsBefore = db.session.length;

    const response = await auth.api.signInEmail({
      body: { email: "guarded@example.test", password: PASSWORD },
      returnHeaders: true,
    });

    expect(response.response).toMatchObject({ twoFactorRedirect: true });
    expect(response.headers.get("set-cookie") ?? "").not.toMatch(/session_token=[^;]+/);
    expect(db.session).toHaveLength(sessionsBefore);
  });
});
