import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";
import { CURRENCY_CODE_FORMAT_SCHEMA, LOCALE_SCHEMA } from "./regional.js";

/**
 * Environment configuration for UI (Vite) applications
 * Uses @t3-oss/env-core with clientPrefix for client-side validation
 */
export const env = createEnv({
  /**
   * The prefix that client-side variables must have in Vite.
   * This is enforced both at a type-level and at runtime.
   */
  clientPrefix: "VITE_",

  /**
   * Specify your client-side environment variables schema here.
   * These variables are exposed to the client.
   */
  client: {
    VITE_API_URL: z.string().url().default("http://localhost:3000"),
    // Product name shown on the auth pages. The `create` CLI rewrites it to the project name.
    VITE_APP_NAME: z.string().min(1).default("Beztack"),
    VITE_BASE_PATH: z.string().default("/").optional(),
    VITE_MERCADO_PAGO_PUBLIC_KEY: z.string().default(""),
    VITE_PAYMENT_PROVIDER: z.enum(["polar", "mercadopago"]).default("polar"),
    // Shows the "Demo" banner. Set it together with the API's DEMO_MODE.
    VITE_DEMO_MODE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    // Optional docs URL for the sidebar "Get Help" link; the link is hidden when unset.
    VITE_DOCS_URL: z.string().url().optional(),
    VITE_SUBSCRIPTION_MODE: z.enum(["user", "organization"]).default("organization"),
    // Project regional defaults (required, no code default)
    // Format only: the browser's Intl currency list varies (Node's is checked in the API env).
    VITE_DEFAULT_CURRENCY: CURRENCY_CODE_FORMAT_SCHEMA,
    VITE_DEFAULT_LOCALE: LOCALE_SCHEMA,
  },

  /**
   * What object holds the environment variables at runtime.
   * For Vite, this is `import.meta.env`.
   */
  runtimeEnv: import.meta.env,

  /**
   * Makes it so empty strings are treated as undefined.
   * `SOME_VAR: z.string()` and `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});

if (env.VITE_PAYMENT_PROVIDER === "mercadopago" && !env.VITE_MERCADO_PAGO_PUBLIC_KEY) {
  const message =
    'Missing required environment variable "VITE_MERCADO_PAGO_PUBLIC_KEY" for PAYMENT_PROVIDER=mercadopago';
  // Vite's config loads this file in Node, where there is no import.meta.env.
  const isDevelopment = import.meta.env
    ? import.meta.env.DEV === true
    : process.env.NODE_ENV === "development";
  if (!isDevelopment) {
    throw new Error(message);
  }
  console.warn(message);
}
