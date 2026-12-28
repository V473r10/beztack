import { missingCredentials, notConfiguredMessage } from "@beztack/env/credentials";
import type { BetterAuthPlugin } from "better-auth";
import { createError } from "h3";

/**
 * The project has no payment credentials yet, which only `nitro dev` allows.
 * Nothing at the Payment provider can exist, so this is not an outage.
 */
const PAYMENTS_NOT_CONFIGURED_CODE = "payments_not_configured";
const SERVICE_UNAVAILABLE = 503;

const CUSTOMER_PORTAL_PATH = "/api/auth/customer/";

export function arePaymentsConfigured(): boolean {
  return missingCredentials.payments.length === 0;
}

/** Call it before reaching the Payment provider. The error names what to set. */
export function requirePaymentCredentials(): void {
  if (arePaymentsConfigured()) {
    return;
  }
  const message = notConfiguredMessage("Payments", missingCredentials.payments);
  console.error(message);
  throw createError({
    statusCode: SERVICE_UNAVAILABLE,
    message,
    data: { code: PAYMENTS_NOT_CONFIGURED_CODE },
  });
}

/** Takes the place of the Polar plugin, whose routes would otherwise answer 404. */
export function paymentsNotConfiguredPlugin(): BetterAuthPlugin {
  return {
    id: "payments-not-configured",
    onRequest: async (request) => {
      if (!new URL(request.url).pathname.startsWith(CUSTOMER_PORTAL_PATH)) {
        return;
      }
      const message = notConfiguredMessage("Payments", missingCredentials.payments);
      console.error(message);
      return {
        response: Response.json(
          { code: PAYMENTS_NOT_CONFIGURED_CODE, message },
          { status: SERVICE_UNAVAILABLE },
        ),
      };
    },
  };
}
