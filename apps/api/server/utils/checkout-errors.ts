import { createError } from "h3";

/**
 * Checkout refusals the buyer reads. The UI translates each code
 * (`billing.errors` in its locales) and falls back to the message.
 */
const PLAN_NOT_FOR_SALE_CODE = "plan_not_for_sale";
const PLAN_COMING_SOON_CODE = "plan_coming_soon";
const PLANS_UNAVAILABLE_CODE = "plans_unavailable";

export function planNotForSaleError() {
  return createError({
    statusCode: 400,
    message: "This plan is not for sale",
    data: { code: PLAN_NOT_FOR_SALE_CODE },
  });
}

/** A "coming soon" plan is shown on the pricing page but cannot be bought. */
export function planComingSoonError() {
  return createError({
    statusCode: 409,
    message: "This plan is not available yet",
    data: { code: PLAN_COMING_SOON_CODE },
  });
}

/** The Pricing catalog could not be read, so nothing can be sold. */
export function plansUnavailableError() {
  return createError({
    statusCode: 503,
    message: "Plans are unavailable right now. Try again in a moment.",
    data: { code: PLANS_UNAVAILABLE_CODE },
  });
}
