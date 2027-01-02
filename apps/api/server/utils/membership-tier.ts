import { BASE_TIERS, TIER_IDS } from "@beztack/db/plan-catalog";
import type { MembershipTier } from "./membership";

/**
 * The Membership a plan's tier (or a product's name) gives: the highest tier it
 * names. Anything unknown is Free, and checkout sells no Free plan.
 */
export function mapTier(value: string | undefined): MembershipTier {
  const normalized = value?.toLowerCase() ?? "";
  return TIER_IDS.toReversed().find((tier) => normalized.includes(tier)) ?? "free";
}

/** Whether paying for this tier gives more than Free: the only tiers that can be sold. */
export function grantsMembership(tier: unknown): tier is string {
  return typeof tier === "string" && mapTier(tier) !== "free";
}

/**
 * The tier of `plan-catalog.ts` with exactly this id, ignoring case and outer
 * spaces, or null. Stricter than `mapTier`, which would read a tier into a product name.
 */
export function knownTier(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return (
    BASE_TIERS.find((tier) => tier.canonicalTierId.toLowerCase() === normalized)?.canonicalTierId ??
    null
  );
}
