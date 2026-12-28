export type SyncStatus = "synced" | "local-only" | "remote-only" | "out-of-sync";

export type SyncDiff = {
  field: string;
  localValue: unknown;
  remoteValue: unknown;
};

export type Product = {
  id: string;
  name: string;
  description?: string;
  type: string;
  price: { amount: number; currency: string };
  interval: string;
  intervalCount: number;
  metadata?: Record<string, unknown>;
};

export type DbPlan = {
  id: string;
  provider: string;
  providerPlanId: string | null;
  canonicalTierId: string;
  displayName: string;
  description: string | null;
  features: string[] | null;
  limits: Record<string, number> | null;
  permissions: string[] | null;
  /** Integer minor units of `currency` (ADR 0007): 900 is US$ 9.00. */
  price: number;
  currency: string;
  interval: string | null;
  intervalCount: number | null;
  displayOrder: number | null;
  highlighted: boolean | null;
  soon: boolean;
  visible: boolean | null;
  status: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Why checkout refuses a plan (`apps/api/server/utils/plan-sale.ts`). */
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

/** A tier of the project's plan catalog, as the API lists it. */
export type TierChoice = { id: string; name: string };

export type SyncedPlanView = {
  localPlan: DbPlan | null;
  remoteProduct: Product | null;
  syncStatus: SyncStatus;
  diffs: SyncDiff[];
  /** Null when checkout sells the plan, and for the free plan. */
  saleBlocker: SaleBlocker | null;
  /** The tier an import takes from the product; null when the App admin must choose it. */
  remoteTier: string | null;
};

export type EditState = {
  canonicalTierId: string | null;
  displayName: string;
  description: string;
  features: string;
  limits: string;
  permissions: string;
  displayOrder: number | null;
  highlighted: boolean;
  soon: boolean;
  visible: boolean;
};

export type CreatePlanState = {
  displayName: string;
  description: string;
  canonicalTierId: string;
  price: string;
  currency: string;
  interval: string;
  intervalCount: string;
  features: string;
  limits: string;
  permissions: string;
  displayOrder: string;
  highlighted: boolean;
  soon: boolean;
  visible: boolean;
};

/**
 * What lowering a plan's storage contribution would do, as the API answers before it
 * is confirmed: the File owners it would put over their Storage quota.
 */
export type QuotaChangePreview = {
  owners: Array<{
    owner: { type: "organization" | "user"; id: string };
    usedBytes: number;
    quotaBytes: number;
    excessBytes: number;
  }>;
  /** Their excess in total, in bytes. */
  excessBytes: number;
};
