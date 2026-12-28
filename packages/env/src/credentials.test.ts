import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findMissingCredentials, notConfiguredMessage } from "./credentials";

const DEV_SERVER = { BEZTACK_DEV_SERVER: "true" };

function readExample(path: string): Record<string, string> {
  const content = readFileSync(resolve(import.meta.dirname, "../../..", path), "utf8");
  return { ...parseEnv(content) } as Record<string, string>;
}

/** What the README asks a new person to set. */
const README_VALUES = {
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  APP_URL: "http://localhost:5173",
  DEFAULT_CURRENCY: "USD",
  DEFAULT_LOCALE: "en-US",
};
const EXAMPLE = { ...readExample("apps/api/.env.example"), ...README_VALUES };

const CONFIGURED: Record<string, string> = {
  ...EXAMPLE,
  POLAR_ACCESS_TOKEN: "polar-test-token",
  POLAR_WEBHOOK_SECRET: "polar-test-secret",
  POLAR_ORGANIZATION_ID: "11111111-1111-4111-8111-111111111110",
  POLAR_BASIC_MONTHLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111111",
  POLAR_BASIC_YEARLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111112",
  POLAR_PRO_MONTHLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111113",
  POLAR_PRO_YEARLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111114",
  POLAR_ULTIMATE_MONTHLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111115",
  POLAR_ULTIMATE_YEARLY_PRODUCT_ID: "11111111-1111-4111-8111-111111111116",
  RESEND_API_KEY: "test-key",
  RESEND_FROM_EMAIL: "hello@acme.test",
};

async function loadApiEnv(variables: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(variables)) {
    vi.stubEnv(name, value);
  }
  return (await import("./api")).env;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("missing credentials", () => {
  it("finds the placeholders of both .env.example files", () => {
    for (const path of ["apps/api/.env.example", ".env.example"]) {
      const missing = findMissingCredentials({ ...readExample(path), ...DEV_SERVER });

      expect(missing.payments).toHaveLength(9);
      expect(missing.email).toContain("RESEND_API_KEY");
    }
    expect(
      findMissingCredentials({ ...EXAMPLE, ...DEV_SERVER, PAYMENT_PROVIDER: "mercadopago" })
        .payments,
    ).toEqual(["MERCADO_PAGO_ACCESS_TOKEN"]);
  });

  it("finds nothing in a configured project", () => {
    expect(findMissingCredentials({ ...CONFIGURED, ...DEV_SERVER })).toEqual({
      payments: [],
      email: [],
    });
  });

  it("keeps payments on when only the webhook secret is a placeholder, as today", () => {
    const variables = {
      ...CONFIGURED,
      ...DEV_SERVER,
      POLAR_WEBHOOK_SECRET: EXAMPLE.POLAR_WEBHOOK_SECRET,
    };

    expect(findMissingCredentials(variables).payments).toEqual([]);
    expect(findMissingCredentials({ ...variables, POLAR_WEBHOOK_SECRET: "" }).payments).toEqual([
      "POLAR_WEBHOOK_SECRET",
    ]);
  });

  it("finds nothing outside the development server, so the API stays strict", () => {
    const nothing = { payments: [], email: [] };

    expect(findMissingCredentials(EXAMPLE)).toEqual(nothing);
    expect(findMissingCredentials({ ...EXAMPLE, NODE_ENV: "development" })).toEqual(nothing);
    expect(findMissingCredentials({ ...EXAMPLE, ...DEV_SERVER, NODE_ENV: "production" })).toEqual(
      nothing,
    );
  });

  it("names the variables and never their values", () => {
    expect(notConfiguredMessage("Email", ["RESEND_API_KEY"])).toBe(
      "Email is not configured. Set RESEND_API_KEY in apps/api/.env",
    );
  });
});

describe("API env without payment or email credentials", () => {
  const withoutCredentials = Object.fromEntries(
    Object.entries(EXAMPLE).map(([name, value]) => [
      name,
      /^(POLAR|MERCADO|PAYMENTS|RESEND)_/.test(name) && name !== "POLAR_SERVER" ? "" : value,
    ]),
  );

  it("starts under nitro dev with the values of .env.example, or with none", async () => {
    await expect(loadApiEnv({ ...EXAMPLE, ...DEV_SERVER })).resolves.toBeDefined();
    await expect(loadApiEnv({ ...withoutCredentials, ...DEV_SERVER })).resolves.toBeDefined();
    await expect(
      loadApiEnv({ ...withoutCredentials, ...DEV_SERVER, PAYMENT_PROVIDER: "mercadopago" }),
    ).resolves.toBeDefined();
  });

  it.each([
    ["a build or a server that sets no NODE_ENV", {}],
    ["a server that sets NODE_ENV=development", { NODE_ENV: "development" }],
    ["production", { NODE_ENV: "production" }],
    ["production, even with the flag", { ...DEV_SERVER, NODE_ENV: "production" }],
  ])("refuses to start in %s", async (_where, variables) => {
    await expect(loadApiEnv({ ...EXAMPLE, ...variables })).rejects.toThrow(
      'Environment variable "POLAR_BASIC_MONTHLY_PRODUCT_ID" must be a valid UUID',
    );
    await expect(loadApiEnv({ ...withoutCredentials, ...variables })).rejects.toThrow();
    for (const name of Object.keys(CONFIGURED).filter((key) =>
      /^(POLAR_.*(ID|TOKEN|SECRET)|RESEND_.*)$/.test(key),
    )) {
      await expect(loadApiEnv({ ...CONFIGURED, ...variables, [name]: "" })).rejects.toThrow();
    }
  });

  it.each([
    ["POLAR_ORGANIZATION_ID", "not-a-uuid"],
    ["RESEND_FROM_EMAIL", "not-an-email"],
    ["PAYMENTS_SUCCESS_URL", "not a url"],
    ["DATABASE_URL", ""],
    ["BETTER_AUTH_SECRET", ""],
  ])("still refuses a wrong %s under nitro dev", async (name, value) => {
    await expect(loadApiEnv({ ...EXAMPLE, ...DEV_SERVER, [name]: value })).rejects.toThrow();
  });
});
