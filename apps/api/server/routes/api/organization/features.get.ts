import { BASE_TIERS } from "@beztack/db/plan-catalog";
import { createError, defineEventHandler, getQuery } from "h3";
import { getMembershipInfo, hasAccessToTier, requireAuth } from "@/server/utils/membership";
import { assertOrganizationMember } from "@/server/utils/organization-access";
import { STORAGE_BYTES_LIMIT, STORAGE_GRACE_DAYS_LIMIT } from "@/server/utils/storage-quota";
import { findTierPlan } from "@/server/utils/tier-plan";

export default defineEventHandler(async (event) => {
  // Require authentication
  const user = await requireAuth(event);

  // Get organization ID from query params
  const query = getQuery(event);
  const organizationId = (query.organizationId as string) || user.session.activeOrganizationId;

  if (!organizationId) {
    throw createError({
      statusCode: 400,
      statusMessage: "Organization ID is required",
    });
  }

  // Only members may read an Organization's membership and features.
  await assertOrganizationMember(user, organizationId);

  try {
    // Get membership info for the organization
    const membership = await getMembershipInfo(user.user.id, organizationId);

    // The tier's row in the Pricing catalog, or its default when the database has none.
    const plan =
      (await findTierPlan(membership.tier, membership.billingCadence)) ??
      BASE_TIERS.find((tier) => tier.canonicalTierId === membership.tier);

    // Storage is not one of these limits: the Storage quota is answered by
    // GET /api/files/storage alone (ADR 0010).
    const {
      [STORAGE_BYTES_LIMIT]: _storageBytes,
      [STORAGE_GRACE_DAYS_LIMIT]: _storageGraceDays,
      ...limits
    } = plan?.limits ?? {};

    return {
      success: true,
      data: {
        organizationId,
        membership: {
          tier: membership.tier,
          hasActiveSubscription: membership.hasActiveSubscription,
          expiresAt: membership.expiresAt,
          benefits: membership.benefits,
        },
        features: {
          available: plan?.features ?? [],
          limits,
        },
        access: {
          canAccessPro: hasAccessToTier(membership.tier, "pro"),
          canAccessUltimate: hasAccessToTier(membership.tier, "ultimate"),
        },
      },
    };
  } catch (_error) {
    throw createError({
      statusCode: 500,
      statusMessage: "Failed to fetch organization features",
    });
  }
});
