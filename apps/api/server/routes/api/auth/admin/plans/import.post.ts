/**
 * POST /api/auth/admin/plans/import — Import a remote provider product into the DB
 *
 * The tier is the one the App admin chose, else the one in the product's own
 * metadata. Without a known tier the answer is a 400 `plan_tier_required`:
 * the product's name is never read for one.
 */
import { randomUUID } from "node:crypto";
import { db, plan } from "@beztack/db";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { ensurePaymentProvider } from "@/lib/payments";
import { invalidateProductsCache } from "@/server/utils/products-cache";
import { knownTier } from "@/server/utils/membership-tier";
import { requireAdmin } from "@/server/utils/require-auth";

const importSchema = z.object({
  remoteProductId: z.string().min(1),
  canonicalTierId: z.string().optional(),
  displayOrder: z.number().optional(),
});

export default defineEventHandler(async (event) => {
  await requireAdmin(event);

  const adapter = await ensurePaymentProvider();

  const rawBody = await readBody(event);
  const body = importSchema.parse(rawBody);

  const remoteProduct = await adapter.getProduct(body.remoteProductId);

  if (!remoteProduct) {
    throw createError({
      statusCode: 404,
      message: "Remote product not found",
    });
  }

  const canonicalTierId = knownTier(body.canonicalTierId ?? remoteProduct.metadata?.tier);
  if (!canonicalTierId) {
    throw createError({
      statusCode: 400,
      message: "Choose the tier this plan gives before importing it",
      data: { code: "plan_tier_required" },
    });
  }

  const planId = randomUUID();

  const [newPlan] = await db
    .insert(plan)
    .values({
      id: planId,
      provider: adapter.provider,
      providerPlanId: remoteProduct.id,
      canonicalTierId,
      displayName: remoteProduct.name,
      description: remoteProduct.description ?? null,
      price: remoteProduct.price.amount,
      currency: remoteProduct.price.currency,
      interval: remoteProduct.interval,
      intervalCount: remoteProduct.intervalCount,
      displayOrder: body.displayOrder ?? null,
      status: "active",
    })
    .returning();

  // The public Products response is built from these plans: drop its cache.
  invalidateProductsCache();

  return { plan: newPlan };
});
