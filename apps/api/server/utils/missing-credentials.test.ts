/**
 * A project without payment or email credentials, which only `nitro dev` starts.
 */
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuth } from "./auth-config";

const mocks = vi.hoisted(() => ({
  missing: { payments: [] as string[], email: [] as string[] },
  createPaymentProvider: vi.fn(),
}));

vi.mock("@beztack/env/credentials", async (importActual) => ({
  ...(await importActual<typeof import("@beztack/env/credentials")>()),
  missingCredentials: mocks.missing,
}));
vi.mock("@/env", () => ({ env: { PAYMENT_PROVIDER: "polar", DEMO_MODE: false } }));
vi.mock("@beztack/payments", () => ({
  createPaymentProvider: mocks.createPaymentProvider,
  getPaymentProvider: () => ({ provider: "polar" }),
  resetPaymentProvider: vi.fn(),
}));
vi.mock("./demo-subscription-store", () => ({ createDbDemoSubscriptionStore: vi.fn() }));

const { ensurePaymentProvider } = await import("@/lib/payments");
const { paymentsNotConfiguredPlugin } = await import("./missing-credentials");

const APP_URL = "https://app.example.test";
const MESSAGE = "Payments are not configured. Set POLAR_ACCESS_TOKEN in apps/api/.env";

beforeEach(() => {
  mocks.missing.payments = ["POLAR_ACCESS_TOKEN"];
  mocks.createPaymentProvider.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

function post(path: string, body: unknown): Request {
  return new Request(`${APP_URL}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL },
    body: JSON.stringify(body),
  });
}

function setup(sendResult: unknown) {
  return createAuth({
    database: memoryAdapter({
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
    }),
    appName: "beztack-test",
    appUrl: APP_URL,
    corsOrigins: "",
    appAdminEmails: [],
    sendEmail: async () => sendResult,
    plugins: [paymentsNotConfiguredPlugin()],
  });
}

describe("without payment credentials", () => {
  it("fails before reaching the provider, naming what is missing here and in the log", async () => {
    await expect(ensurePaymentProvider()).rejects.toMatchObject({
      statusCode: 503,
      message: MESSAGE,
      data: { code: "payments_not_configured" },
    });
    expect(mocks.createPaymentProvider).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(MESSAGE);
  });

  it("answers the customer portal with the same message", async () => {
    const auth = setup({ success: true });

    const response = await auth.handler(new Request(`${APP_URL}/api/auth/customer/portal`));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "payments_not_configured", message: MESSAGE });
  });

  it("reaches the provider once they are set", async () => {
    mocks.missing.payments = [];

    await expect(ensurePaymentProvider()).resolves.toMatchObject({ provider: "polar" });
  });
});

describe("without email credentials", () => {
  const refusal = { success: false, notConfigured: true, error: "Set RESEND_API_KEY" };

  it("refuses a magic link, naming what is missing", async () => {
    const response = await setup(refusal).handler(
      post("/sign-in/magic-link", { email: "visitor@example.test" }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: "EMAIL_NOT_CONFIGURED",
      message: "Set RESEND_API_KEY",
    });
  });

  it("still signs a person up", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("")),
    );
    const response = await setup(refusal).handler(
      post("/sign-up/email", {
        email: "visitor@example.test",
        password: "correct-horse-battery-staple",
        name: "Visitor",
      }),
    );
    vi.unstubAllGlobals();

    expect(response.status).toBe(200);
  });

  it("hides any other delivery failure from the caller, as before", async () => {
    const response = await setup({ success: false, error: "provider down" }).handler(
      post("/sign-in/magic-link", { email: "visitor@example.test" }),
    );

    expect(response.status).toBe(200);
  });
});
