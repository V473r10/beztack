import { BASE_TIERS } from "@beztack/db/plan-catalog";
import { describe, expect, it } from "vitest";
import { grantsMembership, knownTier } from "./membership-tier";
import { type SaleBlocker, planSaleBlocker } from "./plan-sale";

type View = Parameters<typeof planSaleBlocker>[0];
type LocalPlan = NonNullable<View["localPlan"]>;

const REMOTE = { id: "prod_1" } as View["remoteProduct"];

function localPlan(overrides: Partial<LocalPlan> = {}): LocalPlan {
  return {
    provider: "polar",
    providerPlanId: "prod_1",
    canonicalTierId: "pro",
    price: 2900,
    interval: "month",
    visible: true,
    status: "active",
    soon: false,
    ...overrides,
  } as LocalPlan;
}

describe("planSaleBlocker", () => {
  it("is null for a plan checkout sells", () => {
    expect(planSaleBlocker({ localPlan: localPlan(), remoteProduct: REMOTE }, "polar")).toBeNull();
  });

  it("is null for the free plan, which nobody buys", () => {
    const free = localPlan({ canonicalTierId: "free", price: 0, providerPlanId: null });

    expect(planSaleBlocker({ localPlan: free, remoteProduct: null }, "polar")).toBeNull();
  });

  it.each<[SaleBlocker, Partial<LocalPlan>]>([
    ["other_provider", { provider: "mercadopago" }],
    ["tier_grants_nothing", { canonicalTierId: "custom" }],
    ["tier_grants_nothing", { canonicalTierId: "enterprise" }],
    ["tier_grants_nothing", { canonicalTierId: "free" }],
    ["inactive", { status: "inactive" }],
    ["hidden", { visible: false }],
    ["unsupported_interval", { interval: "week" }],
    ["coming_soon", { soon: true }],
  ])("answers %s for %j", (blocker, overrides) => {
    const view = { localPlan: localPlan(overrides), remoteProduct: REMOTE };

    expect(planSaleBlocker(view, "polar")).toBe(blocker);
  });

  it("tells an unlinked plan from one whose product is gone", () => {
    const unlinked = localPlan({ providerPlanId: null });

    expect(planSaleBlocker({ localPlan: unlinked, remoteProduct: null }, "polar")).toBe("unlinked");
    expect(planSaleBlocker({ localPlan: localPlan(), remoteProduct: null }, "polar")).toBe(
      "missing_at_provider",
    );
  });

  it("asks to import a product that has no plan", () => {
    expect(planSaleBlocker({ localPlan: null, remoteProduct: REMOTE }, "polar")).toBe(
      "not_imported",
    );
  });
});

describe("tiers", () => {
  it.each(["basic", "Pro", "ultimate"])("%s grants a Membership", (tier) => {
    expect(grantsMembership(tier)).toBe(true);
  });

  it.each(["free", "custom", "enterprise", "gold", "", undefined, 3])(
    "%s grants nothing",
    (tier) => {
      expect(grantsMembership(tier)).toBe(false);
    },
  );

  it("knows a tier the project added to its catalog", () => {
    const [free] = BASE_TIERS;
    BASE_TIERS.push({ ...free, canonicalTierId: "gold" } as (typeof BASE_TIERS)[number]);
    try {
      expect(knownTier("Gold")).toBe("gold");
    } finally {
      BASE_TIERS.pop();
    }
    expect(knownTier("Gold")).toBeNull();
  });

  it("knows only the catalog's tiers, by their exact name", () => {
    expect(knownTier(" Pro ")).toBe("pro");
    expect(knownTier("free")).toBe("free");
    for (const value of ["Pro - Monthly", "custom", "", undefined, 3]) {
      expect(knownTier(value)).toBeNull();
    }
  });
});
