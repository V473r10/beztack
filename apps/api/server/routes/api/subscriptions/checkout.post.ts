/**
 * Unified Checkout endpoint
 * Works with both Polar and Mercado Pago based on PAYMENT_PROVIDER config
 */

import type { PaymentProviderAdapter } from "@beztack/payments";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { env } from "@/env";
import { ensurePaymentProvider } from "@/lib/payments";
import { resolveProductByCanonicalPlan } from "@/lib/payments/catalog";
import { getCatalogProducts } from "@/lib/payments/catalog-mp";
import type { Product } from "@/lib/payments/types";
import { applyAdminTierOverride } from "@/server/utils/admin-tier-override";
import { resolveCheckoutCallbackUrls } from "@/server/utils/checkout-callback-urls";
import {
  planComingSoonError,
  planNotForSaleError,
  plansUnavailableError,
} from "@/server/utils/checkout-errors";
import { type AuthenticatedUser, requireAuth } from "@/server/utils/membership";
import { grantsMembership } from "@/server/utils/membership-tier";
import { getAppAdminEmails, organizationAccess } from "@/server/domain/organization-access";
import { requireOrganizationBillingManagerAccess } from "@/server/utils/organization-access";
import { organizationRequiredError } from "@/server/utils/organization-required";
import { ensureProviderCustomer } from "@/server/utils/provider-customer";

const TIER_IDS = ["free", "basic", "pro", "ultimate"] as const;

/**
 * Keys that are not listed are dropped, not rejected: clients already in use
 * send a `metadata` object, and billing metadata is the server's to decide
 * (`buildCheckoutMetadata`).
 */
const checkoutSchema = z.object({
  productId: z.string().min(1).optional(),
  planId: z.enum(TIER_IDS).optional(),
  billingPeriod: z.enum(["monthly", "yearly"]).default("monthly"),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
  organizationId: z.string().optional(),
  upgrade: z.boolean().optional(),
});

type CheckoutInput = z.infer<typeof checkoutSchema>;

function getAuthRole(auth: AuthenticatedUser): string | string[] | null {
  const role = (auth.user as { role?: unknown }).role;
  if (typeof role === "string") {
    return role;
  }
  if (Array.isArray(role) && role.every((entry) => typeof entry === "string")) {
    return role;
  }
  return null;
}

function resolveCheckoutOrganizationId(
  parsed: CheckoutInput,
  auth: AuthenticatedUser,
): string | undefined {
  if (env.SUBSCRIPTION_MODE !== "organization") {
    return;
  }

  return parsed.organizationId ?? auth.session?.activeOrganizationId ?? undefined;
}

function resolveCheckoutProduct(
  products: Product[],
  productId: string | undefined,
  planId: string | undefined,
  billingPeriod: "monthly" | "yearly",
) {
  if (productId) {
    return products.find((product) => product.id === productId) ?? null;
  }

  if (!planId) {
    return null;
  }

  return resolveProductByCanonicalPlan(products, planId, billingPeriod);
}

function validateCheckoutInput(parsed: CheckoutInput, providerName: string): void {
  if (providerName === "mercadopago" && parsed.billingPeriod === "yearly") {
    throw createError({
      statusCode: 400,
      message: "Yearly billing is not available with MercadoPago",
    });
  }

  if (!(parsed.productId || parsed.planId)) {
    throw createError({
      statusCode: 400,
      message: "Either productId or planId is required",
    });
  }
}

async function readCatalog(paymentProvider: string): Promise<Product[]> {
  try {
    return await getCatalogProducts(paymentProvider);
  } catch (error) {
    console.error(
      "[checkout] Could not read the Pricing catalog:",
      error instanceof Error ? error.message : error,
    );
    throw plansUnavailableError();
  }
}

type OfferedProduct = { product: Product; tier: string };

type Offer = {
  products: OfferedProduct[];
  /** Why a product is not among `products`, for the server log. */
  refusalReason: (productId: string) => string;
};

/**
 * The provider's products that the Pricing catalog offers (active and visible
 * plans), with the catalog's plan data. The catalog alone names the tier, and
 * a tier that gives no Membership is not for sale: the buyer would pay and
 * stay on Free.
 */
async function resolveOffer(provider: PaymentProviderAdapter): Promise<Offer> {
  const [providerProducts, catalog] = await Promise.all([
    provider.listProducts(),
    readCatalog(provider.provider),
  ]);
  const plans = new Map(catalog.map((plan) => [plan.id, plan]));

  return {
    products: providerProducts.flatMap((product) => {
      const plan = plans.get(product.id);
      const tier = plan?.metadata?.tier;
      if (!(plan && grantsMembership(tier))) {
        return [];
      }
      return [
        { product: { ...product, metadata: { ...product.metadata, ...plan.metadata } }, tier },
      ];
    }),
    refusalReason: (productId) => {
      if (!providerProducts.some((product) => product.id === productId)) {
        return "the payment provider does not list it";
      }
      const plan = plans.get(productId);
      return plan
        ? `its plan's tier "${plan.metadata?.tier}" grants no Membership`
        : "no active, visible plan is linked to it in the Pricing catalog";
    },
  };
}

/**
 * Everything the provider will echo back to the Subscription projection. It
 * comes from the session, the billing gate and the product being charged,
 * never from the request.
 */
function buildCheckoutMetadata(input: {
  userId: string;
  organizationId: string | undefined;
  tier: string;
}): Record<string, string> {
  return {
    userId: input.userId,
    ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    tier: input.tier,
  };
}

function rethrowOrWrap(error: unknown): never {
  if (
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  ) {
    throw error;
  }

  if (error instanceof z.ZodError) {
    throw createError({
      statusCode: 400,
      message: "Invalid request data",
    });
  }

  throw createError({
    statusCode: 500,
    message: error instanceof Error ? error.message : "Failed to create checkout",
  });
}

export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const body = await readBody(event);
    const parsed = checkoutSchema.parse(body);
    const appAdminEmails = getAppAdminEmails();
    const actor = {
      id: auth.user.id,
      email: auth.user.email,
      role: getAuthRole(auth),
    };
    const organizationId = resolveCheckoutOrganizationId(parsed, auth);
    if (env.SUBSCRIPTION_MODE === "organization") {
      // An App admin without an organization still reaches the Admin tier override.
      if (!(organizationId || organizationAccess.isAppAdmin(actor))) {
        throw organizationRequiredError();
      }
      await requireOrganizationBillingManagerAccess(auth, organizationId);
    }

    if (organizationAccess.isAppAdmin(actor)) {
      const result = await applyAdminTierOverride({
        actor,
        appAdminEmails,
        billingPeriod: parsed.billingPeriod,
        organizationId,
        planId: parsed.planId,
        productId: parsed.productId,
        provider: env.PAYMENT_PROVIDER,
        sourceAction: "checkout",
        subscriptionMode: env.SUBSCRIPTION_MODE === "organization" ? "organization" : "user",
        userId: auth.user.id,
      });
      return {
        provider: "beztack",
        resultKind: result.kind,
        changed: result.changed,
        adminTierOverride: {
          target: result.target,
          tier: result.override.tier,
          billingCadence: result.override.billingCadence,
          realSubscriptionsUnchanged: true,
        },
      };
    }

    const provider = await ensurePaymentProvider();
    const checkoutUrls = resolveCheckoutCallbackUrls({
      configuredSuccessUrl: env.PAYMENTS_SUCCESS_URL || env.POLAR_SUCCESS_URL,
      configuredCancelUrl: env.PAYMENTS_CANCEL_URL || env.POLAR_CANCEL_URL,
    });

    validateCheckoutInput(parsed, provider.provider);

    const offer = await resolveOffer(provider);
    const selectedProduct = resolveCheckoutProduct(
      offer.products.map(({ product }) => product),
      parsed.productId,
      parsed.planId,
      parsed.billingPeriod,
    );
    const selected = offer.products.find(({ product }) => product === selectedProduct);

    if (!(selectedProduct && selected)) {
      console.warn("[checkout] Refused a plan that is not for sale:", {
        productId: parsed.productId,
        planId: parsed.planId,
        billingPeriod: parsed.billingPeriod,
        reason: parsed.productId
          ? offer.refusalReason(parsed.productId)
          : "no plan for sale has this tier and billing period",
      });
      throw planNotForSaleError();
    }

    if (selectedProduct.metadata?.soon === true) {
      throw planComingSoonError();
    }

    if (parsed.upgrade) {
      throw createError({
        statusCode: 410,
        message: "Subscription Plan changes must use the Plan change acceptance route",
      });
    }

    await ensureProviderCustomer(provider, {
      id: auth.user.id,
      email: auth.user.email,
      name: auth.user.name,
    });

    const result = await provider.createCheckout({
      productId: selectedProduct.id,
      customerEmail: auth.user.email,
      customerId: auth.user.id,
      successUrl: checkoutUrls.successUrl,
      cancelUrl: checkoutUrls.cancelUrl,
      metadata: buildCheckoutMetadata({
        userId: auth.user.id,
        organizationId,
        tier: selected.tier,
      }),
    });

    return {
      provider: provider.provider,
      checkoutId: result.id,
      checkoutUrl: result.url,
    };
  } catch (error) {
    rethrowOrWrap(error);
  }
});
