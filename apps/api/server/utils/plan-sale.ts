import type { SyncedPlanView } from "@/lib/payments/sync";
import { grantsMembership } from "./membership-tier";

/** Why checkout refuses a plan or product. Plan Sync shows one of these to the App admin. */
export type SaleBlocker =
  | "not_imported"
  | "other_provider"
  | "unlinked"
  | "missing_at_provider"
  | "tier_grants_nothing"
  | "inactive"
  | "hidden"
  | "unsupported_interval"
  | "coming_soon";

/**
 * The first reason checkout would refuse this plan, or null when it sells it.
 * Null too for the free plan: it is shown on the pricing page and never bought.
 */
export function planSaleBlocker(
  { localPlan, remoteProduct }: Pick<SyncedPlanView, "localPlan" | "remoteProduct">,
  provider: string,
): SaleBlocker | null {
  if (!localPlan) {
    return "not_imported";
  }
  if (localPlan.provider !== provider) {
    return "other_provider";
  }
  if (localPlan.canonicalTierId === "free" && localPlan.price === 0) {
    return null;
  }
  if (!localPlan.providerPlanId) {
    return "unlinked";
  }
  if (!remoteProduct) {
    return "missing_at_provider";
  }
  if (!grantsMembership(localPlan.canonicalTierId)) {
    return "tier_grants_nothing";
  }
  if (localPlan.status !== "active") {
    return "inactive";
  }
  if (!localPlan.visible) {
    return "hidden";
  }
  if (!(localPlan.interval === "month" || localPlan.interval === "year")) {
    return "unsupported_interval";
  }
  return localPlan.soon ? "coming_soon" : null;
}

/**
 * `planSaleBlocker` for the target of a Plan change, where the free plan is
 * refused too because it is never bought. Checkout applies the same conditions
 * in its own `resolveOffer`: change both together.
 */
export function checkoutBlocker(
  view: Parameters<typeof planSaleBlocker>[0],
  provider: string,
): SaleBlocker | null {
  const blocker = planSaleBlocker(view, provider);
  if (blocker) {
    return blocker;
  }
  return grantsMembership(view.localPlan?.canonicalTierId) ? null : "tier_grants_nothing";
}
