/**
 * The tier contributor's production dependencies: Membership from
 * `getMembershipInfo` (which already applies an Admin tier override) and
 * limits from this project's Pricing catalog rows. Loaded lazily by
 * `storage-quota.ts`, so its tests never load `@beztack/db` or `@/env`.
 */
import { db, plan as planTable } from "@beztack/db";
import { eq } from "drizzle-orm";
import { env } from "@/env";
import { getMembershipInfo } from "./membership";
import type { TierContributorDependencies } from "./storage-quota";

const INTERVAL_BY_CADENCE = { monthly: "month", yearly: "year" } as const;

type CatalogRow = {
  canonicalTierId: string;
  provider: string;
  interval: string | null;
  status: string | null;
  limits: Record<string, number> | null;
};

/**
 * The catalog row whose limits apply to a tier: this provider's rows for the
 * tier, preferring an active one, then the Membership's Billing cadence, then
 * the monthly row. Limits are expected to match across a tier's cadences.
 */
export function pickTierRow(
  rows: CatalogRow[],
  options: { provider: string; tier: string; billingCadence: "monthly" | "yearly" | null },
): CatalogRow | null {
  const interval = options.billingCadence ? INTERVAL_BY_CADENCE[options.billingCadence] : "month";
  const score = (row: CatalogRow) =>
    (row.status === "active" ? 4 : 0) +
    (row.interval === interval ? 2 : 0) +
    (row.interval === "month" ? 1 : 0);

  const candidates = rows.filter(
    (row) => row.provider === options.provider && row.canonicalTierId === options.tier,
  );
  return candidates.sort((left, right) => score(right) - score(left))[0] ?? null;
}

export async function productionTierContributorDependencies(): Promise<TierContributorDependencies> {
  return {
    subscriptionMode: env.SUBSCRIPTION_MODE === "organization" ? "organization" : "user",
    async membershipOf({ userId, organizationId }) {
      const membership = await getMembershipInfo(userId, organizationId);
      return { tier: membership.tier, billingCadence: membership.billingCadence };
    },
    async tierLimitsOf(tier, billingCadence) {
      const rows = await db
        .select({
          canonicalTierId: planTable.canonicalTierId,
          provider: planTable.provider,
          interval: planTable.interval,
          status: planTable.status,
          limits: planTable.limits,
        })
        .from(planTable)
        .where(eq(planTable.canonicalTierId, tier));

      const row = pickTierRow(rows, { provider: env.PAYMENT_PROVIDER, tier, billingCadence });
      return row?.limits ?? null;
    },
  };
}
