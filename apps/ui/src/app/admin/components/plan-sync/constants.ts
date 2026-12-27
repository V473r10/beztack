import { env } from "@/env";
import type { CreatePlanState, SaleBlocker } from "./types";

export const TIER_OPTIONS = [
  { value: "free", label: "Free" },
  { value: "basic", label: "Basic" },
  { value: "pro", label: "Pro" },
  { value: "ultimate", label: "Ultimate" },
  { value: "custom", label: "Custom" },
];

/** Tiers a plan can really give. "Custom" gives nothing, so no plan is imported or corrected to it. */
export const KNOWN_TIER_OPTIONS = TIER_OPTIONS.filter((tier) => tier.value !== "custom");

/** Read after "Not for sale: ". */
export const SALE_BLOCKER_TEXT: Record<SaleBlocker, string> = {
  not_imported: "import it to sell it.",
  other_provider: "it belongs to another payment provider.",
  unlinked: "no product of the payment provider is linked to it.",
  missing_at_provider: "the payment provider no longer lists its product.",
  tier_grants_nothing: "its tier gives buyers nothing. Choose the right tier.",
  inactive: "it is not active.",
  hidden: "it is hidden.",
  unsupported_interval: "only monthly and yearly plans can be sold.",
  coming_soon: "it is marked as coming soon.",
};

export const INTERVAL_OPTIONS = [
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
];

export const MP_INTERVAL_OPTIONS = [{ value: "month", label: "Month" }];

export const MAX_FEATURES_DISPLAY = 4;
// biome-ignore lint/style/noMagicNumbers: Skeleton items array
export const SKELETON_ITEMS = [1, 2, 3, 4] as const;

export const INITIAL_CREATE_STATE: CreatePlanState = {
  displayName: "",
  description: "",
  canonicalTierId: "basic",
  price: "",
  currency: env.VITE_DEFAULT_CURRENCY,
  interval: "month",
  intervalCount: "1",
  features: "",
  limits: "{}",
  permissions: "",
  displayOrder: "",
  highlighted: false,
  soon: false,
  visible: true,
};
