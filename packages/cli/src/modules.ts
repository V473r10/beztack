import { EMAIL_STAND_IN } from "./email-stand-in.js";

export type AppName = "api" | "ui" | "docs";
export type PaymentProvider = "polar" | "mercadopago";

/** A small file that takes the place of a removed package. */
export interface StandIn {
  /** The package it replaces. */
  replaces: string;
  path: string;
  /** How the app imports it. */
  specifier: string;
  content: string;
}

export interface ModuleDefinition {
  name: string; // 'auth', 'payments', etc.
  label: string; // User-friendly text for the UI
  description?: string; // Short description for the UI
  required: boolean;
  packageDir?: string; // 'packages/email' - if removed, module is disabled
  npmDeps?: string[]; // deps to remove from package.json
  nxProjects?: string[]; // Nx projects affected
  fileGlobs?: string[]; // files to delete when removing module
  wrappers?: string[]; // components around the app that are safe to take off
  standIn?: StandIn; // for a package the core cannot do without
  hasApiModule?: boolean; // has apps/api/server/modules/{name}/
  hasUiFeature?: boolean; // has apps/ui/src/features/{name}/
}

/** Files only one payment provider needs. The provider that is not chosen loses them. */
export const PAYMENT_PROVIDER_FILES: Record<PaymentProvider, string[]> = {
  polar: ["apps/api/server/routes/api/polar/**/*"],
  mercadopago: ["apps/api/server/routes/api/payments/mercado-pago/**/*"],
};

export const modules: ModuleDefinition[] = [
  {
    name: "auth",
    label: "Auth (required)",
    description: "Core authentication with Better Auth",
    required: true,
    nxProjects: ["api", "ui"],
    hasApiModule: true,
    hasUiFeature: true,
    fileGlobs: [
      "apps/api/server/modules/auth/**/*",
      "apps/api/server/routes/api/auth/**/*",
      "apps/ui/src/features/auth/**/*",
      "apps/ui/src/app/auth/**/*",
    ],
  },
  {
    name: "payments",
    label: "Payments",
    description: "Payment processing (Polar or Mercado Pago)",
    required: false,
    nxProjects: ["api", "ui"],
    hasApiModule: true,
    hasUiFeature: true,
    // Membership decides who can do what, so its code and the payment packages it
    // reads stay. What goes is what charges: pages, checkout, plan changes, webhooks.
    npmDeps: ["@mercadopago/sdk-react", "mercadopago"],
    fileGlobs: [
      "apps/api/server/modules/payments/**/*",
      "apps/api/server/routes/api/subscriptions/**/*",
      "apps/api/server/routes/api/polar/**/*",
      "apps/api/server/routes/api/payments/mercado-pago/**/*",
      "apps/api/server/tests/money-end-to-end.db.test.ts",
      "apps/api/server/tests/plan-change-*.test.ts",
      "apps/api/server/tests/subscriptions-*.test.ts",
      "apps/ui/src/features/payments/**/*",
      "apps/ui/src/app/billing/**/*",
      "apps/ui/src/app/examples/mercado-pago-demo.tsx",
      "apps/ui/src/components/payments/**/*",
      "apps/ui/src/hooks/use-payment-events.ts",
      "apps/ui/src/hooks/use-polar-products.tsx",
      "apps/ui/src/hooks/use-subscription-details.test.ts",
      "apps/ui/src/hooks/use-subscription-details.ts",
      "apps/ui/src/hooks/use-subscriptions.test.ts",
      "apps/ui/src/hooks/use-subscriptions.ts",
      "apps/ui/src/lib/money-surfaces.test.tsx",
      "apps/ui/src/types/polar-pricing.ts",
    ],
  },
  {
    name: "email",
    label: "Email",
    description: "Email sending with React Email and Resend",
    required: false,
    packageDir: "packages/email",
    npmDeps: ["@beztack/email", "resend", "@react-email/components"],
    nxProjects: ["api"],
    hasApiModule: true,
    hasUiFeature: false,
    fileGlobs: ["apps/api/server/modules/email/**/*", "apps/api/server/routes/api/email/**/*"],
    standIn: EMAIL_STAND_IN,
  },
  {
    name: "ai",
    label: "AI",
    description: "AI integration with Vercel AI SDK",
    required: false,
    packageDir: "packages/ai",
    npmDeps: ["@beztack/ai", "ai"],
    nxProjects: ["api", "ui"],
    hasApiModule: true,
    hasUiFeature: true,
    fileGlobs: [
      "apps/api/server/modules/ai/**/*",
      "apps/ui/src/features/ai/**/*",
      "apps/ui/src/app/ai/**/*",
    ],
  },
  {
    name: "ocr",
    label: "OCR",
    description: "Optical Character Recognition with Tesseract.js",
    required: false,
    packageDir: "packages/ocr",
    npmDeps: ["@beztack/ocr", "tesseract.js"],
    nxProjects: ["api", "ui"],
    hasApiModule: true,
    hasUiFeature: true,
    fileGlobs: [
      "apps/api/server/modules/ocr/**/*",
      "apps/ui/src/features/ocr/**/*",
      "apps/ui/src/app/ocr/**/*",
    ],
  },
  {
    name: "state",
    label: "State Management",
    description: "URL state management with nuqs",
    required: false,
    packageDir: "packages/state",
    npmDeps: ["@beztack/state", "nuqs"],
    wrappers: ["NuqsAdapter"],
    nxProjects: ["ui", "docs"],
    hasApiModule: false,
    hasUiFeature: true,
    fileGlobs: ["apps/ui/src/features/state/**/*", "apps/ui/src/app/examples/nuqs-demo.tsx"],
  },
];
