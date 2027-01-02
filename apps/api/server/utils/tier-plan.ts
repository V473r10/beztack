import { db, plan as planTable } from "@beztack/db";
import { and, eq } from "drizzle-orm";
import { env } from "@/env";
import type { MembershipBillingCadence } from "./membership";

const INTERVAL_BY_CADENCE = { monthly: "month", yearly: "year" } as const;

export type TierPlan = {
  id: string;
  interval: string | null;
  status: string | null;
  features: string[] | null;
  limits: Record<string, number> | null;
};

/**
 * The Pricing catalog row whose features and limits apply to a tier, among
 * this provider's rows for it, or null when it has none: the Membership's
 * Billing cadence first (the monthly row when it has none), then an active row
 * over an archived one.
 */
export async function findTierPlan(
  tier: string,
  billingCadence: MembershipBillingCadence | null,
): Promise<TierPlan | null> {
  const rows: TierPlan[] = await db
    .select({
      id: planTable.id,
      interval: planTable.interval,
      status: planTable.status,
      features: planTable.features,
      limits: planTable.limits,
    })
    .from(planTable)
    .where(and(eq(planTable.provider, env.PAYMENT_PROVIDER), eq(planTable.canonicalTierId, tier)));

  const interval = billingCadence ? INTERVAL_BY_CADENCE[billingCadence] : "month";
  const rank = (row: TierPlan) => [row.interval === interval, row.status === "active"];
  return (
    rows.toSorted((left, right) => {
      const [leftCadence, leftActive] = rank(left);
      const [rightCadence, rightActive] = rank(right);
      return Number(rightCadence) - Number(leftCadence) || Number(rightActive) - Number(leftActive);
    })[0] ?? null
  );
}
