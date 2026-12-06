/**
 * POST /api/auth/admin/plans — Create a new plan in both DB and payment provider
 */
import { randomUUID } from "node:crypto";
import { db, plan } from "@beztack/db";
import type { BillingInterval } from "@beztack/payments";
import { ISO_4217_MINOR_UNITS } from "@beztack/payments/money";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { env } from "@/env";
import { ensurePaymentProvider } from "@/lib/payments";
import { classifyBillingCadence } from "@/server/utils/plan-change";
import { planLimitsSchema } from "@/server/utils/plan-limits";
import { invalidateProductsCache } from "@/server/utils/products-cache";
import { requireAdmin } from "@/server/utils/require-auth";

/** `plan.price` is a 32-bit integer column: a larger price would be a database error (500). */
const MAX_PRICE_MINOR_UNITS = 2_147_483_647;

const createSchema = z.object({
  displayName: z.string().min(1),
  description: z.string().nullable().optional(),
  canonicalTierId: z.string().default("custom"),
  // Integer minor units of `currency` (900 = US$ 9.00, ADR 0007).
  price: z.number().int().positive().max(MAX_PRICE_MINOR_UNITS),
  // An ISO 4217 code, stored upper-case ("usd" is accepted as "USD"). Omitted -> the project
  // DEFAULT_CURRENCY (no built-in regional default).
  currency: z
    .string()
    .trim()
    .transform((code) => code.toUpperCase())
    .refine((code) => Object.hasOwn(ISO_4217_MINOR_UNITS, code), {
      message: "currency must be an ISO 4217 currency code",
    })
    .optional(),
  interval: z.string().default("month"),
  intervalCount: z.number().int().positive().default(1),
  features: z.array(z.string()).optional(),
  limits: planLimitsSchema.optional(),
  permissions: z.array(z.string()).optional(),
  displayOrder: z.number().nullable().optional(),
  highlighted: z.boolean().optional(),
  soon: z.boolean().optional(),
  visible: z.boolean().optional(),
});

export default defineEventHandler(async (event) => {
  await requireAdmin(event);

  const adapter = await ensurePaymentProvider();

  const rawBody = await readBody(event);
  const data = createSchema.parse(rawBody);

  // Beztack supports monthly and yearly Billing cadences only, on every
  // Payment provider; anything else would be misread downstream.
  if (!classifyBillingCadence(data)) {
    throw createError({
      statusCode: 400,
      message: "Only monthly or yearly Billing cadences are supported",
      data: { code: "unsupported_billing_cadence" },
    });
  }

  if (adapter.provider === "mercadopago") {
    if (data.interval !== "month") {
      throw createError({
        statusCode: 400,
        message: "MercadoPago only supports monthly billing intervals",
      });
    }
    if (data.intervalCount !== 1) {
      throw createError({
        statusCode: 400,
        message: "MercadoPago only supports an interval count of 1 for monthly billing",
      });
    }
  }

  const currency = data.currency ?? env.DEFAULT_CURRENCY;

  const remoteProduct = await adapter.createProduct({
    name: data.displayName,
    description: data.description ?? undefined,
    type: "plan",
    price: { amount: data.price, currency },
    interval: data.interval as BillingInterval,
    intervalCount: data.intervalCount,
  });

  const planId = randomUUID();

  const [newPlan] = await db
    .insert(plan)
    .values({
      id: planId,
      provider: adapter.provider,
      providerPlanId: remoteProduct.id,
      canonicalTierId: data.canonicalTierId,
      displayName: data.displayName,
      description: data.description ?? null,
      price: data.price,
      currency,
      interval: data.interval,
      intervalCount: data.intervalCount,
      features: data.features ?? [],
      limits: data.limits ?? {},
      permissions: data.permissions ?? [],
      displayOrder: data.displayOrder ?? null,
      highlighted: data.highlighted ?? false,
      soon: data.soon ?? false,
      visible: data.visible ?? true,
      status: "active",
    })
    .returning();

  // The public Products response is built from these plans: drop its cache.
  invalidateProductsCache();

  return { plan: newPlan, syncStatus: "synced" };
});
