import type { MembershipTier } from "./membership";

/** The tier ids of the Pricing catalog (`packages/db/src/plan-catalog.ts`). */
const CATALOG_TIERS = ["free", "basic", "pro", "ultimate"] as const;

export type CatalogTier = (typeof CATALOG_TIERS)[number];

/** The Membership a plan's tier (or a product's name) gives. Anything unknown is Free. */
export function mapTier(value: string | undefined): MembershipTier {
  const normalized = value?.trim().toLowerCase() ?? "";

  if (normalized.includes("enterprise") || normalized.includes("ultimate")) {
    return "ultimate";
  }

  if (normalized.includes("pro")) {
    return "pro";
  }

  if (normalized.includes("basic")) {
    return "basic";
  }

  return "free";
}

/** Whether paying for this tier gives more than Free: the only tiers that can be sold. */
export function grantsMembership(tier: unknown): tier is string {
  return typeof tier === "string" && mapTier(tier) !== "free";
}

/**
 * The catalog tier with exactly this id, ignoring case and outer spaces, or
 * null. Stricter than `mapTier`, which would read a tier into a product name.
 */
export function knownTier(value: unknown): CatalogTier | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return CATALOG_TIERS.find((tier) => tier === normalized) ?? null;
}
