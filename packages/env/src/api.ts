import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";
import { missingCredentials } from "./credentials.js";
import { assertDemoSandboxPayments } from "./demo.js";
import { CURRENCY_CODE_SCHEMA, LOCALE_SCHEMA } from "./regional.js";

const URL_SCHEMA = z.string().url();
const URL_LIST_SCHEMA = z.string().refine(
  (value) =>
    value
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean)
      .every((url) => URL_SCHEMA.safeParse(url).success),
  "Must be a comma-separated list of valid URLs",
);
const UUID_SCHEMA = z.string().uuid();
const BOOLEAN_FLAG_SCHEMA = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const BOOLEAN_FLAG_DEFAULT_TRUE_SCHEMA = z
  .enum(["true", "false"])
  .default("true")
  .transform((value) => value === "true");

const PAYMENT_PROVIDERS = ["polar", "mercadopago"] as const;

/** Reported by the feature that needs it instead of stopping `nitro dev`. */
function isKnownMissing(name: string): boolean {
  return missingCredentials.payments.includes(name) || missingCredentials.email.includes(name);
}

function emailCredential(name: string, schema: z.ZodString | z.ZodEmail) {
  return isKnownMissing(name) ? z.string().default("") : schema;
}

function assertRequired(name: string, value: string): void {
  if (!(value || isKnownMissing(name))) {
    throw new Error(
      `Missing required environment variable "${name}" for the selected payment provider`,
    );
  }
}

function assertUrl(name: string, value: string): void {
  const parsed = URL_SCHEMA.safeParse(value);
  if (value && !parsed.success) {
    throw new Error(`Environment variable "${name}" must be a valid URL`);
  }
}

function assertUuid(name: string, value: string): void {
  const parsed = UUID_SCHEMA.safeParse(value);
  if (!(parsed.success || isKnownMissing(name))) {
    throw new Error(`Environment variable "${name}" must be a valid UUID`);
  }
}

/**
 * Environment configuration for API (Nitro) applications
 * Uses @t3-oss/env-core for server-side validation
 */
export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here.
   * This makes sure the app isn't built with invalid env vars.
   */
  server: {
    // Database
    DATABASE_URL: z.string().url(),

    // Project regional defaults (required, no code default)
    DEFAULT_CURRENCY: CURRENCY_CODE_SCHEMA,
    DEFAULT_LOCALE: LOCALE_SCHEMA,

    // App admin
    APP_ADMIN_EMAILS: z.string().default(""),

    // Better Auth
    BETTER_AUTH_SECRET: z.string().min(1),
    BETTER_AUTH_URL: z.string().url(),
    APP_NAME: z.string().min(1),

    // Polar
    POLAR_ACCESS_TOKEN: z.string().default(""),
    POLAR_WEBHOOK_SECRET: z.string().default(""),
    POLAR_SERVER: z.enum(["sandbox", "production"]).default("sandbox"),
    POLAR_BASIC_MONTHLY_PRODUCT_ID: z.string().default(""),
    POLAR_BASIC_YEARLY_PRODUCT_ID: z.string().default(""),
    POLAR_PRO_MONTHLY_PRODUCT_ID: z.string().default(""),
    POLAR_PRO_YEARLY_PRODUCT_ID: z.string().default(""),
    POLAR_ULTIMATE_MONTHLY_PRODUCT_ID: z.string().default(""),
    POLAR_ULTIMATE_YEARLY_PRODUCT_ID: z.string().default(""),
    POLAR_SUCCESS_URL: z.string().default(""),
    POLAR_CANCEL_URL: z.string().default(""),
    POLAR_ORGANIZATION_ID: z.string().default(""),

    // Provider-neutral payment URLs (preferred)
    PAYMENTS_SUCCESS_URL: z.string().default(""),
    PAYMENTS_CANCEL_URL: z.string().default(""),

    // Resend
    RESEND_FROM_NAME: emailCredential("RESEND_FROM_NAME", z.string().min(1)),
    RESEND_FROM_EMAIL: emailCredential("RESEND_FROM_EMAIL", z.string().email()),
    RESEND_API_KEY: emailCredential("RESEND_API_KEY", z.string().min(1)),

    // MercadoPago
    MERCADO_PAGO_ACCESS_TOKEN: z.string().default(""),
    MERCADO_PAGO_APPLICATION_ID: z.string().default(""),
    MERCADO_PAGO_WEBHOOK_SECRET: z.string().default(""),
    MERCADO_PAGO_INTEGRATOR_ID: z.string().default(""),

    // Payment Provider Switch
    PAYMENT_PROVIDER: z.enum(PAYMENT_PROVIDERS).default("polar"),

    // Subscription Mode
    SUBSCRIPTION_MODE: z.enum(["user", "organization"]).default("organization"),

    // Create a Personal organization for every new user at sign-up. Turn off
    // for projects that want users to create organizations explicitly.
    PERSONAL_ORGANIZATION_ON_SIGNUP: BOOLEAN_FLAG_DEFAULT_TRUE_SCHEMA,

    // UI URL
    APP_URL: z.string().url(),

    // Files storage (apps/api/file-kinds.ts). The Template stores Public Files
    // on Vercel Blob in production, which reads this token. Optional here:
    // a project whose file-kinds.ts uses another backend does not need it.
    BLOB_READ_WRITE_TOKEN: z.string().optional(),
    // Private Files on Vercel Blob, in a second store created private (a
    // store is public or private for good). Optional for the same reason.
    BLOB_PRIVATE_READ_WRITE_TOKEN: z.string().optional(),
    // Files' storage alarm: APP_ADMIN_EMAILS are emailed once each time the
    // total bytes stored pass this many bytes. Unset turns the alarm off.
    FILES_STORAGE_ALARM_BYTES: z.coerce.number().int().positive().optional(),

    // Extra browser origins allowed by API CORS (comma-separated).
    // The origin of APP_URL is always allowed.
    CORS_ORIGINS: URL_LIST_SCHEMA.default(""),

    // Public live demo (see docs/demo.md). DEMO_MODE refuses to start unless
    // the active payment provider is in sandbox.
    DEMO_MODE: BOOLEAN_FLAG_SCHEMA,
    // Mercado Pago has no sandbox switch: test credentials look like live ones.
    // The operator attests here that the credentials are the test ones.
    DEMO_MERCADO_PAGO_SANDBOX_CONFIRMED: BOOLEAN_FLAG_SCHEMA,
    // Read only by the demo seed script. The admin email must also be on APP_ADMIN_EMAILS.
    DEMO_ADMIN_EMAIL: z.string().default(""),
    DEMO_ADMIN_PASSWORD: z.string().default(""),
    // Password of the seeded customer, read only by the demo seed script, to record the walkthrough.
    DEMO_CUSTOMER_PASSWORD: z.string().default(""),

    // Node
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  },

  /**
   * What object holds the environment variables at runtime.
   * For Nitro/Node.js, this is `process.env`.
   */
  runtimeEnv: process.env,

  /**
   * Makes it so empty strings are treated as undefined.
   * `SOME_VAR: z.string()` and `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});

/**
 * Scheduled routes read their own `<NAME>_CRON_SECRET` at request time through
 * `requireCronSecret`. Each one is optional (unset disables that job with a
 * 503), but a secret that IS set must be strong enough to guard a public route.
 */
const CRON_SECRET_SUFFIX = "_CRON_SECRET";
const CRON_SECRET_MIN_LENGTH = 32;

for (const [name, value] of Object.entries(process.env)) {
  if (name.endsWith(CRON_SECRET_SUFFIX) && value && value.length < CRON_SECRET_MIN_LENGTH) {
    throw new Error(
      `Environment variable "${name}" must be at least ${CRON_SECRET_MIN_LENGTH} characters`,
    );
  }
}

const activePaymentProvider = env.PAYMENT_PROVIDER;
const successUrl = env.PAYMENTS_SUCCESS_URL || env.POLAR_SUCCESS_URL;
const cancelUrl = env.PAYMENTS_CANCEL_URL || env.POLAR_CANCEL_URL;

if (!isKnownMissing("PAYMENTS_SUCCESS_URL")) {
  assertRequired("PAYMENTS_SUCCESS_URL or POLAR_SUCCESS_URL", successUrl);
}
if (!isKnownMissing("PAYMENTS_CANCEL_URL")) {
  assertRequired("PAYMENTS_CANCEL_URL or POLAR_CANCEL_URL", cancelUrl);
}
assertUrl("PAYMENTS_SUCCESS_URL/POLAR_SUCCESS_URL", successUrl);
assertUrl("PAYMENTS_CANCEL_URL/POLAR_CANCEL_URL", cancelUrl);

if (activePaymentProvider === "polar") {
  assertRequired("POLAR_ACCESS_TOKEN", env.POLAR_ACCESS_TOKEN);
  assertRequired("POLAR_WEBHOOK_SECRET", env.POLAR_WEBHOOK_SECRET);
  assertRequired("POLAR_BASIC_MONTHLY_PRODUCT_ID", env.POLAR_BASIC_MONTHLY_PRODUCT_ID);
  assertRequired("POLAR_BASIC_YEARLY_PRODUCT_ID", env.POLAR_BASIC_YEARLY_PRODUCT_ID);
  assertRequired("POLAR_PRO_MONTHLY_PRODUCT_ID", env.POLAR_PRO_MONTHLY_PRODUCT_ID);
  assertRequired("POLAR_PRO_YEARLY_PRODUCT_ID", env.POLAR_PRO_YEARLY_PRODUCT_ID);
  assertRequired("POLAR_ULTIMATE_MONTHLY_PRODUCT_ID", env.POLAR_ULTIMATE_MONTHLY_PRODUCT_ID);
  assertRequired("POLAR_ULTIMATE_YEARLY_PRODUCT_ID", env.POLAR_ULTIMATE_YEARLY_PRODUCT_ID);
  assertRequired("POLAR_ORGANIZATION_ID", env.POLAR_ORGANIZATION_ID);

  assertUuid("POLAR_BASIC_MONTHLY_PRODUCT_ID", env.POLAR_BASIC_MONTHLY_PRODUCT_ID);
  assertUuid("POLAR_BASIC_YEARLY_PRODUCT_ID", env.POLAR_BASIC_YEARLY_PRODUCT_ID);
  assertUuid("POLAR_PRO_MONTHLY_PRODUCT_ID", env.POLAR_PRO_MONTHLY_PRODUCT_ID);
  assertUuid("POLAR_PRO_YEARLY_PRODUCT_ID", env.POLAR_PRO_YEARLY_PRODUCT_ID);
  assertUuid("POLAR_ULTIMATE_MONTHLY_PRODUCT_ID", env.POLAR_ULTIMATE_MONTHLY_PRODUCT_ID);
  assertUuid("POLAR_ULTIMATE_YEARLY_PRODUCT_ID", env.POLAR_ULTIMATE_YEARLY_PRODUCT_ID);
  assertUuid("POLAR_ORGANIZATION_ID", env.POLAR_ORGANIZATION_ID);
}

if (activePaymentProvider === "mercadopago") {
  assertRequired("MERCADO_PAGO_ACCESS_TOKEN", env.MERCADO_PAGO_ACCESS_TOKEN);
  assertRequired("MERCADO_PAGO_APPLICATION_ID", env.MERCADO_PAGO_APPLICATION_ID);
}

if (env.DEMO_MODE) {
  assertDemoSandboxPayments({
    paymentProvider: env.PAYMENT_PROVIDER,
    polarServer: env.POLAR_SERVER,
    mercadoPagoSandboxConfirmed: env.DEMO_MERCADO_PAGO_SANDBOX_CONFIRMED,
  });
}
