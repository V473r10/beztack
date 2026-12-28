/**
 * PATCH /api/auth/admin/plans/:id — Update a plan's catalog metadata
 *
 * Lowering the plan's storage contribution (`limits.storageBytes`), or moving the
 * plan to another tier (`canonicalTierId`), may put File owners over their
 * Storage quota (ADR 0010). Without `confirm: true` it is not saved: the
 * answer is a 409 whose `data.preview` names those owners and their total
 * excess.
 */
import { db, plan } from "@beztack/db";
import { eq } from "drizzle-orm";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { ensurePaymentProvider } from "@/lib/payments";
import { loweredStorageContributions, planLimitsSchema } from "@/server/utils/plan-limits";
import { invalidateProductsCache } from "@/server/utils/products-cache";
import { requireAdmin } from "@/server/utils/require-auth";
import {
  previewCatalogEdit,
  recalculateAfterCatalogEdit,
} from "@/server/utils/storage-overage-triggers";

const updateSchema = z.object({
  // canonicalTierId is a NOT NULL column (packages/db schema): accept a value
  // to change it, but never null — nulling a required column is a type error.
  canonicalTierId: z.string().optional(),
  displayName: z.string().optional(),
  description: z.string().nullable().optional(),
  features: z.array(z.string()).optional(),
  limits: planLimitsSchema.optional(),
  permissions: z.array(z.string()).optional(),
  displayOrder: z.number().nullable().optional(),
  highlighted: z.boolean().optional(),
  soon: z.boolean().optional(),
  visible: z.boolean().optional(),
  /** Save an edit that lowers Storage quotas after its preview. */
  confirm: z.boolean().optional(),
});

export default defineEventHandler(async (event) => {
  await requireAdmin(event);

  const planId = event.context.params?.id;
  if (!planId) {
    throw createError({ statusCode: 400, message: "Missing plan ID" });
  }

  const body = await readBody(event);
  const { confirm, ...data } = updateSchema.parse(body);

  const [existing] = await db.select().from(plan).where(eq(plan.id, planId)).limit(1);

  if (!existing) {
    throw createError({ statusCode: 404, message: "Plan not found" });
  }

  // If linked to a provider, check sync status before editing. The tier is
  // Beztack's own data, so correcting it alone never waits for the provider.
  const { canonicalTierId, ...otherFields } = data;
  const onlyTier = canonicalTierId !== undefined && Object.keys(otherFields).length === 0;
  if (existing.providerPlanId && !onlyTier) {
    const adapter = await ensurePaymentProvider();
    const remoteProduct = await adapter.getProduct(existing.providerPlanId);
    if (remoteProduct) {
      const { buildSyncView } = await import("@/lib/payments/sync");
      const [view] = buildSyncView([existing], [remoteProduct]);
      if (view && view.syncStatus === "out-of-sync") {
        throw createError({
          statusCode: 409,
          message: "Plan is out-of-sync with provider. Resolve sync conflict before editing.",
        });
      }
    }
  }

  const lowered = loweredStorageContributions(existing, data);
  if (lowered.length > 0 && !confirm) {
    throw createError({
      statusCode: 409,
      message:
        "This edit lowers what the plan contributes to Storage quotas and may put File owners over theirs. Confirm to save it.",
      data: {
        code: "storage_quota_confirmation_required",
        preview: await previewCatalogEdit(lowered),
      },
    });
  }

  const [updated] = await db.update(plan).set(data).where(eq(plan.id, planId)).returning();

  // The public Products response is built from these plans: drop its cache.
  invalidateProductsCache();
  // A changed storage contribution or grace period, or a move to another tier,
  // moves every File owner on those tiers.
  const tierMoved =
    data.canonicalTierId !== undefined && data.canonicalTierId !== existing.canonicalTierId;
  if (data.limits || tierMoved) {
    await recalculateAfterCatalogEdit();
  }

  return { plan: updated };
});
