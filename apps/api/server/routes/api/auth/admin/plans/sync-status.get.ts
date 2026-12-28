/**
 * GET /api/auth/admin/plans/sync-status — Compare DB plans with remote provider products
 */
import { db, plan } from "@beztack/db";
import { BASE_TIERS } from "@beztack/db/plan-catalog";
import { defineEventHandler } from "h3";
import { ensurePaymentProvider } from "@/lib/payments";
import { buildSyncView } from "@/lib/payments/sync";
import { knownTier } from "@/server/utils/membership-tier";
import { planSaleBlocker } from "@/server/utils/plan-sale";
import { requireAdmin } from "@/server/utils/require-auth";

export default defineEventHandler(async (event) => {
  await requireAdmin(event);

  const adapter = await ensurePaymentProvider();

  const [dbPlans, remoteProducts] = await Promise.all([
    db.select().from(plan).orderBy(plan.displayOrder),
    adapter.listProducts(),
  ]);

  const plans = buildSyncView(dbPlans, remoteProducts).map((view) => ({
    ...view,
    saleBlocker: planSaleBlocker(view, adapter.provider),
    // The tier an import would take from the product; null means the admin chooses it.
    remoteTier: knownTier(view.remoteProduct?.metadata?.tier),
  }));

  // The tiers a plan can be imported with or corrected to.
  const tiers = BASE_TIERS.map((tier) => ({ id: tier.canonicalTierId, name: tier.displayName }));

  return { plans, provider: adapter.provider, tiers };
});
