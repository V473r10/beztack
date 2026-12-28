/**
 * Which payment and email credentials the API lacks, while it runs under
 * `nitro dev`. There, a project without them starts, and only using payments or
 * email fails, naming what to set. Anywhere else both lists are empty and
 * `api.ts` refuses to start, as it always did.
 */
export type MissingCredentials = {
  payments: string[];
  email: string[];
};

type Variables = Record<string, string | undefined>;

/**
 * Set by `apps/api/nitro.config.ts` for `nitro dev` only. `NODE_ENV` cannot tell:
 * it is often unset in a build or on a server.
 */
const DEV_SERVER_FLAG = "BEZTACK_DEV_SERVER";

const WEBHOOK_SECRET = "POLAR_WEBHOOK_SECRET";

const PROVIDER_CREDENTIALS: Record<string, string[]> = {
  polar: [
    "POLAR_ACCESS_TOKEN",
    WEBHOOK_SECRET,
    "POLAR_ORGANIZATION_ID",
    "POLAR_BASIC_MONTHLY_PRODUCT_ID",
    "POLAR_BASIC_YEARLY_PRODUCT_ID",
    "POLAR_PRO_MONTHLY_PRODUCT_ID",
    "POLAR_PRO_YEARLY_PRODUCT_ID",
    "POLAR_ULTIMATE_MONTHLY_PRODUCT_ID",
    "POLAR_ULTIMATE_YEARLY_PRODUCT_ID",
  ],
  mercadopago: ["MERCADO_PAGO_ACCESS_TOKEN", "MERCADO_PAGO_APPLICATION_ID"],
};

const EMAIL_CREDENTIALS = ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "RESEND_FROM_NAME"];

/** The values that the `.env.example` files and the docs show in place of a credential. */
const PLACEHOLDERS = [
  /your_\w*_here$/,
  /\*{3,}/,
  /x{10,}$/,
  /^\.{3}$/,
  /^0{8}-0{4}-0{4}-0{4}-0{11}\d$/,
  /^email@example\.com$/,
];

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDERS.some((placeholder) => placeholder.test(value));
}

function isMissing(value: string | undefined): boolean {
  return !value || isPlaceholder(value);
}

function isDevServer(variables: Variables): boolean {
  return variables[DEV_SERVER_FLAG] === "true" && variables.NODE_ENV !== "production";
}

function findMissingPayments(variables: Variables): string[] {
  const credentials = PROVIDER_CREDENTIALS[variables.PAYMENT_PROVIDER || "polar"] ?? [];
  const missing = credentials.filter((name) => isMissing(variables[name]));

  for (const use of ["SUCCESS", "CANCEL"]) {
    if (!(variables[`PAYMENTS_${use}_URL`] || variables[`POLAR_${use}_URL`])) {
      missing.push(`PAYMENTS_${use}_URL`);
    }
  }

  // Calls to Polar do not need the webhook secret, so a project that works with
  // a placeholder in it goes on working.
  const isOnlyWebhookPlaceholder =
    missing.length === 1 && missing[0] === WEBHOOK_SECRET && Boolean(variables[WEBHOOK_SECRET]);
  return isOnlyWebhookPlaceholder ? [] : missing;
}

export function findMissingCredentials(variables: Variables): MissingCredentials {
  if (!isDevServer(variables)) {
    return { payments: [], email: [] };
  }
  return {
    payments: findMissingPayments(variables),
    email: EMAIL_CREDENTIALS.filter((name) => isMissing(variables[name])),
  };
}

/** Names the variables, never their values. */
export function notConfiguredMessage(feature: "Payments" | "Email", missing: string[]): string {
  const verb = feature === "Payments" ? "are" : "is";
  return `${feature} ${verb} not configured. Set ${missing.join(", ")} in apps/api/.env`;
}

export const missingCredentials = findMissingCredentials(process.env);
