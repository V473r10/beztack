import { describe, expect, it } from "vitest";
import {
  acceptPlanChange,
  activatePendingPlanChange,
  cancelPendingPlanChange,
  classifyBillingCadence,
  type PendingPlanChangeCancellationInput,
  type PendingPlanChangeProviderOutcome,
  type PendingPlanChangeProviderPort,
  type PendingPlanChangeRecord,
  type PendingPlanChangeRetryStore,
  type PlanChangeCatalogPlan,
  type PlanChangeCurrentSubscription,
  type PlanChangeError,
  type PlanChangePaymentAdapter,
  type PlanChangePreview,
  type PlanChangeStore,
  previewPlanChange,
  reconcileProviderConfirmedPlanChange,
  requireSubscriptionBillingCadence,
  retryFailedPendingPlanChange,
} from "./plan-change";
import type { SaleBlocker } from "./plan-sale";

const MEMBERSHIP_TARGET = { type: "user", id: "user_1" } as const;
const ORGANIZATION_MEMBERSHIP_TARGET = {
  type: "organization",
  id: "org_1",
} as const;
const PAYMENT_PROVIDER = "mercadopago";
const PAYMENT_INTEGRATION_ID = "mp_app_1";
const PERIOD_START = new Date("2026-06-01T00:00:00.000Z");
const PERIOD_END = new Date("2026-07-01T00:00:00.000Z");
const AUTHORIZED_ACTOR = {
  email: "billing@example.com",
  isAppAdmin: false,
  isBillingManager: false,
  userId: "user_1",
};

/** An actor that passed the route's Billing manager gate for the organization. */
const BILLING_MANAGER_ACTOR = { ...AUTHORIZED_ACTOR, isBillingManager: true };
const APP_ADMIN_ACTOR = {
  email: "admin@example.com",
  isAppAdmin: true,
  isBillingManager: false,
  userId: "admin_1",
};

function catalogPlan(overrides: Partial<PlanChangeCatalogPlan> = {}): PlanChangeCatalogPlan {
  return {
    id: "mercadopago_basic_month",
    paymentProvider: PAYMENT_PROVIDER,
    providerPlanId: "provider_basic_month",
    canonicalTierId: "basic",
    tierRank: 1,
    billingCadence: "monthly",
    price: { amount: 2900, currency: "UYU" },
    ...overrides,
  };
}

const PRO_MONTHLY_PLAN = catalogPlan({
  id: "mercadopago_pro_month",
  providerPlanId: "provider_pro_month",
  canonicalTierId: "pro",
  tierRank: 2,
});

/** A non-App-admin preview: the real Plan change, priced. */
async function previewPricedPlanChange(
  input: Parameters<typeof previewPlanChange>[0],
): Promise<PlanChangePreview> {
  const preview = await previewPlanChange(input);
  if (preview.kind !== "plan-change-preview") {
    throw new Error(`Expected a priced Plan change preview, got ${preview.kind}`);
  }
  return preview;
}

type ProviderPortCall = Parameters<PendingPlanChangeProviderPort["applyPlanChange"]>[0];

function createProviderPort(
  outcome: (() => Promise<PendingPlanChangeProviderOutcome>) | PendingPlanChangeProviderOutcome = {
    applied: true,
  },
): PendingPlanChangeProviderPort & { calls: ProviderPortCall[] } {
  const calls: ProviderPortCall[] = [];
  return {
    calls,
    applyPlanChange(input) {
      calls.push(input);
      return typeof outcome === "function" ? outcome() : Promise.resolve(outcome);
    },
  };
}

function createStore(options: {
  currentSubscription?: PlanChangeCurrentSubscription | null;
  existingPendingPlanChanges?: PendingPlanChangeRecord[];
  failMoveMembership?: boolean;
  failSavePendingPlanChange?: boolean;
  operationLog?: string[];
  plans: PlanChangeCatalogPlan[];
  /** Why checkout refuses a plan, by plan id; a plan not listed is on sale. */
  saleBlockers?: Record<string, SaleBlocker>;
}): PlanChangeStore &
  Pick<PendingPlanChangeRetryStore, "requeueFailedPendingPlanChange"> & {
    /** Every row ever stored, oldest first; rows are never removed. */
    ledger: PendingPlanChangeRecord[];
    membershipMoves: Parameters<PlanChangeStore["moveMembershipToPlan"]>[0][];
    /** The `pending` rows, by Subscription. */
    readonly pendingPlanChanges: Map<string, PendingPlanChangeRecord>;
  } {
  const membershipMoves: Parameters<PlanChangeStore["moveMembershipToPlan"]>[0][] = [];
  const ledger: PendingPlanChangeRecord[] = [...(options.existingPendingPlanChanges ?? [])];
  const findPending = (subscriptionId: string) =>
    ledger.find((row) => row.subscriptionId === subscriptionId && row.status === "pending") ?? null;
  const cancel = (subscriptionId: string, cancellation: PendingPlanChangeCancellationInput) => {
    const row = findPending(subscriptionId);
    if (row) {
      row.status = "canceled";
      row.canceledByUserId = cancellation.canceledByUserId;
      row.reason = cancellation.reason;
    }
    return row;
  };

  return {
    ledger,
    membershipMoves,
    get pendingPlanChanges() {
      return new Map(
        ledger.filter((row) => row.status === "pending").map((row) => [row.subscriptionId, row]),
      );
    },
    findCurrentSubscription() {
      return Promise.resolve(options.currentSubscription ?? null);
    },
    cancelPendingPlanChange(subscriptionId, cancellation) {
      return Promise.resolve(cancel(subscriptionId, cancellation));
    },
    markPendingPlanChangeActivated(subscriptionId) {
      const row = findPending(subscriptionId);
      if (row) {
        row.status = "activated";
      }
      return Promise.resolve(row);
    },
    recordPendingPlanChangeActivationFailure(subscriptionId, failure) {
      const row = findPending(subscriptionId);
      if (row) {
        row.activationAttempts += 1;
        row.reason = failure.error;
        if (row.activationAttempts >= failure.maxAttempts) {
          row.status = "failed";
        }
      }
      return Promise.resolve(row);
    },
    findPendingPlanChange(subscriptionId) {
      return Promise.resolve(findPending(subscriptionId));
    },
    requeueFailedPendingPlanChange(pendingPlanChangeId, retry) {
      const row = ledger.find((item) => item.id === pendingPlanChangeId);
      if (!row || row.status !== "failed" || findPending(row.subscriptionId)) {
        return Promise.resolve(null);
      }
      row.status = "pending";
      row.retriedAt = retry.retriedAt;
      row.retriedByUserId = retry.retriedByUserId;
      return Promise.resolve(row);
    },
    listActiveVisiblePricingCatalogPlans(paymentProvider) {
      return Promise.resolve(
        options.plans.filter((plan) => plan.paymentProvider === paymentProvider),
      );
    },
    listPlanChangeCandidates(paymentProvider) {
      return Promise.resolve(
        options.plans
          .filter((plan) => plan.paymentProvider === paymentProvider)
          .map((plan) => ({ plan, saleBlocker: options.saleBlockers?.[plan.id] ?? null })),
      );
    },
    moveMembershipToPlan(input) {
      if (options.failMoveMembership) {
        return Promise.reject(new Error("membership cache unavailable"));
      }
      membershipMoves.push(input);
      options.operationLog?.push("moveMembershipToPlan");
      return Promise.resolve();
    },
    savePendingPlanChange(input) {
      options.operationLog?.push("store-pending");
      if (options.failSavePendingPlanChange) {
        throw new Error("database unavailable");
      }
      cancel(input.subscriptionId, { canceledByUserId: null, reason: "replaced" });
      const row: PendingPlanChangeRecord = {
        ...input,
        activationAttempts: 0,
        canceledByUserId: null,
        id: `pending_${ledger.length + 1}`,
        reason: null,
        retriedAt: null,
        retriedByUserId: null,
        status: "pending",
      };
      ledger.push(row);
      return Promise.resolve(row);
    },
  };
}

function pendingPlanChange(
  overrides: Partial<PendingPlanChangeRecord> = {},
): PendingPlanChangeRecord {
  return {
    id: "pending_sub_current",
    acceptedByUserId: "user_1",
    activationAttempts: 0,
    canceledByUserId: null,
    direction: "downgrade",
    effectiveAt: PERIOD_END,
    membershipTarget: MEMBERSHIP_TARGET,
    providerConfirmedPlanChangeId: "provider_pending_change_1",
    reason: null,
    retriedAt: null,
    retriedByUserId: null,
    status: "pending",
    subscriptionId: "sub_current",
    targetPlanSnapshot: catalogPlan(),
    ...overrides,
  };
}

function createPaymentAdapter(
  firstPaymentStatus: "pending" | "confirmed" = "pending",
  operationLog?: string[],
  pendingPlanChangeId = "provider_pending_change_1",
  capabilities: PlanChangePaymentAdapter["capabilities"] = { cadenceChange: false },
): PlanChangePaymentAdapter & {
  pendingConfirmations: Parameters<PlanChangePaymentAdapter["confirmPendingPlanChange"]>[0][];
  upgradeConfirmations: Parameters<PlanChangePaymentAdapter["confirmUpgrade"]>[0][];
} {
  const pendingConfirmations: Parameters<
    PlanChangePaymentAdapter["confirmPendingPlanChange"]
  >[0][] = [];
  const upgradeConfirmations: Parameters<PlanChangePaymentAdapter["confirmUpgrade"]>[0][] = [];

  return {
    capabilities,
    paymentIntegrationId: PAYMENT_INTEGRATION_ID,
    paymentProvider: PAYMENT_PROVIDER,
    pendingConfirmations,
    upgradeConfirmations,
    confirmPendingPlanChange(input) {
      operationLog?.push("provider-confirm");
      pendingConfirmations.push(input);
      return Promise.resolve({
        providerConfirmedPlanChangeId: pendingPlanChangeId,
      });
    },
    confirmUpgrade(input) {
      upgradeConfirmations.push(input);
      return Promise.resolve({
        firstPayment: {
          id: "pay_1",
          status: firstPaymentStatus,
        },
        providerConfirmedPlanChangeId: "provider_change_1",
        redirectUrl: "https://payments.example/confirm",
      });
    },
  };
}

function currentSubscription(
  overrides: Partial<PlanChangeCurrentSubscription> = {},
): PlanChangeCurrentSubscription {
  return {
    id: "sub_current",
    paymentProvider: PAYMENT_PROVIDER,
    paymentIntegrationId: PAYMENT_INTEGRATION_ID,
    planId: "mercadopago_basic_month",
    providerPlanId: "provider_basic_month",
    subscriptionOwnerUserId: "user_1",
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    ...overrides,
  };
}

async function readRejectedPlanChangeError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error("Expected Plan change preview to fail");
}

describe("classifyBillingCadence", () => {
  it.each([
    { interval: "month", intervalCount: 1, cadence: "monthly" },
    { interval: "month", intervalCount: null, cadence: "monthly" },
    { interval: " Month ", intervalCount: 1, cadence: "monthly" },
    { interval: "year", intervalCount: 1, cadence: "yearly" },
    { interval: "month", intervalCount: 12, cadence: "yearly" },
  ])("classifies $interval x$intervalCount as $cadence", ({ interval, intervalCount, cadence }) => {
    expect(classifyBillingCadence({ interval, intervalCount })).toBe(cadence);
  });

  it.each([
    { interval: "week", intervalCount: 1 },
    { interval: "day", intervalCount: 1 },
    { interval: "month", intervalCount: 2 },
    { interval: "year", intervalCount: 2 },
    { interval: null, intervalCount: 1 },
  ])("rejects the unsupported cadence $interval x$intervalCount", ({ interval, intervalCount }) => {
    expect(classifyBillingCadence({ interval, intervalCount })).toBeNull();
  });
});

describe("requireSubscriptionBillingCadence", () => {
  it("reads the Billing cadence the Payment provider reported", () => {
    expect(
      requireSubscriptionBillingCadence({ billingInterval: "month", billingFrequency: 12 }),
    ).toBe("yearly");
    expect(
      requireSubscriptionBillingCadence({ billingInterval: "month", billingFrequency: "1" }),
    ).toBe("monthly");
  });

  it("returns undefined when the Payment provider reports no cadence", () => {
    expect(requireSubscriptionBillingCadence({})).toBeUndefined();
    expect(requireSubscriptionBillingCadence(undefined)).toBeUndefined();
  });

  it("rejects an unsupported reported cadence with 409 unsupported_billing_cadence", () => {
    let caught: unknown;
    try {
      requireSubscriptionBillingCadence({ billingInterval: "week", billingFrequency: 1 });
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({
      code: "unsupported_billing_cadence" satisfies PlanChangeError["code"],
      statusCode: 409,
    });
  });
});

describe("previewPlanChange", () => {
  it("classifies an Upgrade from Pricing catalog tier rank instead of provider price", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 1000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(preview).toMatchObject({
      kind: "plan-change-preview",
      direction: "upgrade",
      currentPlan: {
        canonicalTierId: "basic",
        billingCadence: "monthly",
      },
      targetPlan: {
        canonicalTierId: "pro",
        billingCadence: "monthly",
      },
    });
  });

  it("credits an Upgrade from the amount actually charged for the current period", async () => {
    // Catalog says Basic costs 2900, but this period was charged 1500 (e.g. a
    // prorated first Payment or a later price edit). Half the period is left.
    const store = createStore({
      currentSubscription: currentSubscription({ currentPeriodChargedAmount: 1500 }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 6000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(preview.firstPayment).toEqual({
      amount: 5250,
      credit: 750,
      currency: "UYU",
      fullAmount: 6000,
    });
    expect(preview.currentPeriod).toEqual({ daysRemaining: 15, totalDays: 30 });
  });

  it("falls back to the catalog price when the charged amount is unknown", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({ currentPeriodChargedAmount: null }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 6000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(preview.firstPayment).toMatchObject({ amount: 4550, credit: 1450 });
  });

  it("gives no credit outside an Upgrade", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        currentPeriodChargedAmount: 6000,
        planId: "mercadopago_pro_month",
        providerPlanId: "provider_pro_month",
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 6000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "basic", billingCadence: "monthly" },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(preview.firstPayment).toEqual({
      amount: 2900,
      credit: 0,
      currency: "UYU",
      fullAmount: 2900,
    });
    expect(preview.currentPeriod).toEqual({ daysRemaining: 15, totalDays: 30 });
  });

  it("classifies a Downgrade from Pricing catalog tier rank instead of provider price", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        planId: "mercadopago_pro_month",
        providerPlanId: "provider_pro_month",
      }),
      plans: [
        catalogPlan({ price: { amount: 5000, currency: "UYU" } }),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 1000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "basic",
        billingCadence: "monthly",
      },
      store,
    });

    expect(preview).toMatchObject({
      direction: "downgrade",
      effectiveTiming: "next_renewal",
      firstPayment: {
        amount: 5000,
        currency: "UYU",
      },
    });
  });

  it("classifies a Cadence change when only Billing cadence changes", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_basic_year",
          providerPlanId: "provider_basic_year",
          billingCadence: "yearly",
          price: { amount: 29_000, currency: "UYU" },
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "basic",
        billingCadence: "yearly",
      },
      store,
    });

    expect(preview).toMatchObject({
      direction: "cadence_change",
      effectiveTiming: "next_renewal",
      currentPlan: { billingCadence: "monthly" },
      targetPlan: { billingCadence: "yearly" },
    });
  });

  it("fails clearly when the target Pricing catalog plan is invalid", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [catalogPlan()],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "ultimate",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "invalid_target" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  describe("a target checkout would refuse", () => {
    const refusal = (options: Pick<Parameters<typeof createStore>[0], "plans" | "saleBlockers">) =>
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: { tierId: "pro", billingCadence: "monthly" },
          store: createStore({ currentSubscription: currentSubscription(), ...options }),
        }),
      );

    it.each([
      ["coming_soon", "plan_coming_soon", 409],
      ["hidden", "plan_not_for_sale", 400],
      ["inactive", "plan_not_for_sale", 400],
      ["missing_at_provider", "plan_not_for_sale", 400],
      ["tier_grants_nothing", "plan_not_for_sale", 400],
      ["unlinked", "plan_not_for_sale", 400],
    ] as const)("%s answers %s", async (blocker, code, statusCode) => {
      await expect(
        refusal({
          plans: [catalogPlan(), PRO_MONTHLY_PLAN],
          saleBlockers: { [PRO_MONTHLY_PLAN.id]: blocker },
        }),
      ).resolves.toMatchObject({ code, statusCode });
    });
  });

  it("picks the plan on sale when a retired one has the same tier and cadence", async () => {
    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store: createStore({
        currentSubscription: currentSubscription(),
        plans: [catalogPlan(), { ...PRO_MONTHLY_PLAN, id: "old_pro" }, PRO_MONTHLY_PLAN],
        saleBlockers: { old_pro: "inactive" },
      }),
    });

    expect(preview.targetPlan.id).toBe(PRO_MONTHLY_PLAN.id);
  });

  it("finds the current plan when a retired one shares its provider product", async () => {
    const preview = await previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store: createStore({
        currentSubscription: currentSubscription(),
        plans: [{ ...catalogPlan(), id: "old_basic" }, catalogPlan(), PRO_MONTHLY_PLAN],
        saleBlockers: { old_basic: "inactive" },
      }),
    });

    expect(preview.currentPlan.id).toBe(catalogPlan().id);
  });

  it("fails clearly when there is no Current Subscription", async () => {
    const store = createStore({
      currentSubscription: null,
      plans: [catalogPlan()],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "basic",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "missing_current_subscription" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  it("rejects a same-tier same-Billing cadence request as not a Plan change", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [catalogPlan()],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "basic",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "not_a_plan_change" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  it("fails closed when the Current Subscription is from another Payment integration", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        paymentIntegrationId: "mp_app_2",
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
      ],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "pro",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "payment_integration_mismatch" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  it("does not treat payer email alone as Subscription owner authorization", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        subscriptionOwnerUserId: null,
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
      ],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "pro",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "unauthorized_plan_change" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  it("authorizes organization Plan changes for Billing managers", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        organizationId: "org_1",
        subscriptionOwnerUserId: null,
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
      ],
    });

    const preview = await previewPricedPlanChange({
      actor: BILLING_MANAGER_ACTOR,
      membershipTarget: ORGANIZATION_MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
    });

    expect(preview.direction).toBe("upgrade");
  });

  it("rejects organization Plan changes when the actor is not a Billing manager", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        organizationId: "org_1",
        subscriptionOwnerUserId: null,
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
      ],
    });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: ORGANIZATION_MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "pro",
            billingCadence: "monthly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "unauthorized_plan_change" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
  });

  it("authorizes App admins for real Subscription Plan changes", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        subscriptionOwnerUserId: "other_user",
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
      ],
    });

    const acceptance = await acceptPlanChange({
      actor: APP_ADMIN_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter: createPaymentAdapter(),
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
    });

    expect(acceptance.direction).toBe("upgrade");
  });

  it("previews an Admin tier override for an App admin with no Current Subscription", async () => {
    const store = createStore({
      currentSubscription: null,
      plans: [catalogPlan(), PRO_MONTHLY_PLAN],
    });

    const preview = await previewPlanChange({
      actor: APP_ADMIN_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store,
    });

    expect(preview).toEqual({
      kind: "admin-tier-override-preview",
      membershipTarget: MEMBERSHIP_TARGET,
      targetPlan: PRO_MONTHLY_PLAN,
      effectiveTiming: "immediately",
      paymentDue: null,
    });
  });

  it("previews an Admin tier override instead of proration when the App admin has a Current Subscription", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [catalogPlan(), PRO_MONTHLY_PLAN],
    });

    const preview = await previewPlanChange({
      actor: APP_ADMIN_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store,
    });

    expect(preview.kind).toBe("admin-tier-override-preview");
    expect(preview).not.toHaveProperty("firstPayment");
  });

  it("rejects an Admin tier override preview for a plan of an unknown tier", async () => {
    const store = createStore({
      currentSubscription: null,
      plans: [PRO_MONTHLY_PLAN, catalogPlan({ id: "plan_ent", canonicalTierId: "enterprise" })],
    });

    await expect(
      previewPlanChange({
        actor: APP_ADMIN_ACTOR,
        membershipTarget: MEMBERSHIP_TARGET,
        paymentProvider: PAYMENT_PROVIDER,
        paymentIntegrationId: PAYMENT_INTEGRATION_ID,
        target: { tierId: "enterprise", billingCadence: "monthly" },
        store,
      }),
    ).rejects.toMatchObject({
      code: "invalid_target",
      statusCode: 400,
      message: "Unsupported Pricing catalog tier: enterprise",
    });
  });

  it("rejects an Admin tier override preview for a target outside the Pricing catalog", async () => {
    const store = createStore({ currentSubscription: null, plans: [catalogPlan()] });

    await expect(
      readRejectedPlanChangeError(
        previewPlanChange({
          actor: APP_ADMIN_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: { tierId: "pro", billingCadence: "monthly" },
          store,
        }),
      ),
    ).resolves.toMatchObject({ code: "invalid_target" satisfies PlanChangeError["code"] });
  });

  describe("the price the person confirmed", () => {
    // Basic paid 2900 for 30 days; Pro costs 5000. 15 days left: 1450 of credit.
    const NOW = new Date("2026-06-16T00:00:00.000Z");
    const CONFIRMED = {
      direction: "upgrade" as const,
      amount: 3550,
      fullAmount: 5000,
      currency: "UYU",
    };

    async function accept(
      confirmedPrice: Parameters<typeof acceptPlanChange>[0]["confirmedPrice"],
      now = NOW,
    ) {
      const paymentAdapter = createPaymentAdapter("pending");
      const outcome = await acceptPlanChange({
        actor: AUTHORIZED_ACTOR,
        membershipTarget: MEMBERSHIP_TARGET,
        paymentAdapter,
        paymentProvider: PAYMENT_PROVIDER,
        paymentIntegrationId: PAYMENT_INTEGRATION_ID,
        target: { tierId: "pro", billingCadence: "monthly" },
        store: createStore({
          currentSubscription: currentSubscription({
            currentPeriodStart: PERIOD_START,
            currentPeriodEnd: PERIOD_END,
          }),
          plans: [catalogPlan(), { ...PRO_MONTHLY_PLAN, price: { amount: 5000, currency: "UYU" } }],
        }),
        now: () => now,
        confirmedPrice,
      }).then(
        () => "accepted",
        (error: PlanChangeError) => `${error.statusCode} ${error.code}`,
      );
      return { outcome, upgrades: paymentAdapter.upgradeConfirmations.length };
    }

    it("accepts the price it was shown", async () => {
      await expect(accept(CONFIRMED)).resolves.toEqual({ outcome: "accepted", upgrades: 1 });
    });

    it("accepts a preview whose credit lost one day since, the smallest step it can move", async () => {
      const nextDay = new Date(NOW.getTime() + 1000);

      await expect(accept(CONFIRMED, nextDay)).resolves.toEqual({
        outcome: "accepted",
        upgrades: 1,
      });
    });

    it.each([
      ["the plan price", { ...CONFIRMED, fullAmount: 4000, amount: 2550 }],
      ["the credit", { ...CONFIRMED, amount: 3000 }],
      ["a single minor unit", { ...CONFIRMED, amount: 3549 }],
      ["the currency", { ...CONFIRMED, currency: "USD" }],
      ["the direction", { ...CONFIRMED, direction: "downgrade" as const }],
    ])("refuses with 409 before any charge when %s changed", async (_what, confirmedPrice) => {
      await expect(accept(confirmedPrice)).resolves.toEqual({
        outcome: "409 price_changed",
        upgrades: 0,
      });
    });

    it("refuses a preview more than one day old", async () => {
      const twoDaysLater = new Date(NOW.getTime() + 2 * 86_400_000);

      await expect(accept(CONFIRMED, twoDaysLater)).resolves.toEqual({
        outcome: "409 price_changed",
        upgrades: 0,
      });
    });
  });

  it("accepts an Upgrade through a narrow Payment Adapter without moving Membership before Payment confirmation", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 5000, currency: "UYU" },
        }),
      ],
    });
    const paymentAdapter = createPaymentAdapter("pending");

    const acceptance = await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(paymentAdapter.upgradeConfirmations).toMatchObject([
      {
        currentSubscriptionId: "sub_current",
        firstPayment: {
          amount: 3550,
          currency: "UYU",
          fullAmount: 5000,
        },
        targetPlan: {
          canonicalTierId: "pro",
        },
      },
    ]);
    expect(acceptance).toMatchObject({
      direction: "upgrade",
      firstPayment: {
        status: "pending",
      },
      membershipMoved: false,
    });
    expect(store.membershipMoves).toEqual([]);
  });

  it("moves Membership for an Upgrade only after first Payment confirmation", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 5000, currency: "UYU" },
        }),
      ],
    });

    const acceptance = await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter: createPaymentAdapter("confirmed"),
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
      now: () => new Date("2026-06-16T00:00:00.000Z"),
    });

    expect(acceptance.membershipMoved).toBe(true);
    expect(store.membershipMoves).toMatchObject([
      {
        membershipTarget: MEMBERSHIP_TARGET,
        paymentId: "pay_1",
        subscriptionId: "sub_current",
        targetPlan: {
          billingCadence: "monthly",
          canonicalTierId: "pro",
        },
      },
    ]);
  });

  it("accepts a Downgrade by storing Beztack-owned Pending Plan change after provider confirmation", async () => {
    const operationLog: string[] = [];
    const store = createStore({
      currentSubscription: currentSubscription({
        planId: "mercadopago_pro_month",
        providerPlanId: "provider_pro_month",
      }),
      operationLog,
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: 5000, currency: "UYU" },
        }),
      ],
    });
    const paymentAdapter = createPaymentAdapter("pending", operationLog);

    const acceptance = await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "basic",
        billingCadence: "monthly",
      },
      store,
    });

    expect(operationLog).toEqual(["provider-confirm", "store-pending"]);
    expect(paymentAdapter.pendingConfirmations).toMatchObject([
      {
        currentSubscriptionId: "sub_current",
        direction: "downgrade",
        targetPlan: {
          canonicalTierId: "basic",
        },
      },
    ]);
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      direction: "downgrade",
      providerConfirmedPlanChangeId: "provider_pending_change_1",
      subscriptionId: "sub_current",
      targetPlanSnapshot: {
        billingCadence: "monthly",
        canonicalTierId: "basic",
      },
    });
    expect(acceptance).toMatchObject({
      direction: "downgrade",
      membershipMoved: false,
      pendingPlanChange: {
        subscriptionId: "sub_current",
      },
    });
    expect(store.membershipMoves).toEqual([]);
  });

  it("replaces the existing Pending Plan change for a Subscription", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        planId: "mercadopago_ultimate_month",
        providerPlanId: "provider_ultimate_month",
      }),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
        }),
        catalogPlan({
          id: "mercadopago_ultimate_month",
          providerPlanId: "provider_ultimate_month",
          canonicalTierId: "ultimate",
          tierRank: 3,
        }),
      ],
    });

    await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter: createPaymentAdapter(),
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "pro",
        billingCadence: "monthly",
      },
      store,
    });
    await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter: createPaymentAdapter(),
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "basic",
        billingCadence: "monthly",
      },
      store,
    });

    expect([...store.pendingPlanChanges]).toHaveLength(1);
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      acceptedByUserId: "user_1",
      targetPlanSnapshot: {
        canonicalTierId: "basic",
      },
    });
    // The replaced change is kept, not deleted.
    expect(store.ledger).toEqual([
      expect.objectContaining({
        canceledByUserId: null,
        reason: "replaced",
        status: "canceled",
        targetPlanSnapshot: expect.objectContaining({ canonicalTierId: "pro" }),
      }),
      expect.objectContaining({ status: "pending" }),
    ]);
  });

  it("rejects Cadence change acceptance when the provider cannot change cadence", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [
        catalogPlan(),
        catalogPlan({
          id: "mercadopago_basic_year",
          providerPlanId: "provider_basic_year",
          billingCadence: "yearly",
          price: { amount: 29_000, currency: "UYU" },
        }),
      ],
    });
    const paymentAdapter = createPaymentAdapter("pending", undefined, undefined, {
      cadenceChange: false,
    });

    await expect(
      readRejectedPlanChangeError(
        acceptPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentAdapter,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          target: {
            tierId: "basic",
            billingCadence: "yearly",
          },
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "unsupported_cadence_change" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
      statusCode: 409,
    });
    expect(paymentAdapter.pendingConfirmations).toEqual([]);
    expect(paymentAdapter.upgradeConfirmations).toEqual([]);
    expect(store.pendingPlanChanges).toEqual(new Map());
  });

  it("accepts a Cadence change for the next renewal when the provider can change cadence", async () => {
    const yearlyPlan = catalogPlan({
      id: "polar_basic_year",
      providerPlanId: "provider_basic_year",
      billingCadence: "yearly",
      price: { amount: 29_000, currency: "UYU" },
    });
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [catalogPlan(), yearlyPlan],
    });
    const paymentAdapter = createPaymentAdapter("pending", undefined, undefined, {
      cadenceChange: true,
    });

    const acceptance = await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "basic", billingCadence: "yearly" },
      store,
    });

    expect(acceptance).toMatchObject({
      direction: "cadence_change",
      membershipMoved: false,
      reconciliationStatus: "settled",
    });
    expect(paymentAdapter.upgradeConfirmations).toEqual([]);
    expect(paymentAdapter.pendingConfirmations).toHaveLength(1);
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      direction: "cadence_change",
      effectiveAt: PERIOD_END,
      status: "pending",
      targetPlanSnapshot: yearlyPlan,
    });
  });

  it("cancels an existing Pending Plan change for an authorized actor", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [catalogPlan()],
    });

    const cancellation = await cancelPendingPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      store,
    });

    expect(cancellation).toMatchObject({
      changed: true,
      canceledPendingPlanChange: {
        subscriptionId: "sub_current",
      },
    });
    expect(store.pendingPlanChanges).toEqual(new Map());
    expect(store.membershipMoves).toEqual([]);
    expect(store.ledger).toEqual([
      expect.objectContaining({
        canceledByUserId: "user_1",
        reason: "user",
        status: "canceled",
      }),
    ]);
  });

  it("rejects Pending Plan change cancellation for an unauthorized actor", async () => {
    const existingPendingPlanChange = pendingPlanChange();
    const store = createStore({
      currentSubscription: currentSubscription({
        subscriptionOwnerUserId: "other_user",
      }),
      existingPendingPlanChanges: [existingPendingPlanChange],
      plans: [catalogPlan()],
    });

    await expect(
      readRejectedPlanChangeError(
        cancelPendingPlanChange({
          actor: AUTHORIZED_ACTOR,
          membershipTarget: MEMBERSHIP_TARGET,
          paymentProvider: PAYMENT_PROVIDER,
          paymentIntegrationId: PAYMENT_INTEGRATION_ID,
          store,
        }),
      ),
    ).resolves.toMatchObject({
      code: "unauthorized_plan_change" satisfies PlanChangeError["code"],
      name: "PlanChangeError",
    });
    expect(store.pendingPlanChanges.get("sub_current")).toBe(existingPendingPlanChange);
  });

  it("keeps one pending per Subscription after cancellation and later replacement", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [
        catalogPlan(),
        catalogPlan({
          canonicalTierId: "free",
          id: "mercadopago_free_month",
          providerPlanId: "provider_free_month",
          price: { amount: 0, currency: "UYU" },
          tierRank: 0,
        }),
      ],
    });
    const paymentAdapter = createPaymentAdapter("pending", undefined, "provider_pending_change_2");

    await cancelPendingPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      store,
    });
    await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "free",
        billingCadence: "monthly",
      },
      store,
    });

    expect([...store.pendingPlanChanges]).toHaveLength(1);
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      providerConfirmedPlanChangeId: "provider_pending_change_2",
      subscriptionId: "sub_current",
    });
    expect(store.membershipMoves).toEqual([]);
    expect(store.ledger.map((row) => [row.status, row.reason])).toEqual([
      ["canceled", "user"],
      ["pending", null],
    ]);
  });

  it("activates a Pending Plan change at renewal using the accepted target snapshot", async () => {
    const acceptedTargetSnapshot = catalogPlan({
      canonicalTierId: "basic",
      id: "mercadopago_basic_year",
      providerPlanId: "provider_basic_year",
      billingCadence: "yearly",
      price: { amount: 29_000, currency: "UYU" },
    });
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [
        pendingPlanChange({
          effectiveAt: PERIOD_END,
          targetPlanSnapshot: acceptedTargetSnapshot,
        }),
      ],
      plans: [catalogPlan()],
    });

    const activation = await activatePendingPlanChange({
      currentSubscriptionId: "sub_current",
      renewalEvidence: {
        occurredAt: new Date("2026-07-01T00:00:00.000Z"),
        paymentId: "pay_renewal_1",
        state: "renewed",
      },
      provider: createProviderPort(),
      store,
    });

    expect(activation).toMatchObject({
      action: "activated",
      currentSubscriptionId: "sub_current",
      kind: "pending-plan-change-activation",
      membershipMoved: true,
    });
    expect(store.membershipMoves).toEqual([
      {
        membershipTarget: MEMBERSHIP_TARGET,
        paymentId: "pay_renewal_1",
        subscriptionId: "sub_current",
        targetPlan: acceptedTargetSnapshot,
      },
    ]);
    expect(store.pendingPlanChanges).toEqual(new Map());
    expect(store.ledger).toEqual([
      expect.objectContaining({ id: "pending_sub_current", status: "activated" }),
    ]);
  });

  it("makes the Payment provider charge the target plan before moving the Membership", async () => {
    const targetPlan = catalogPlan({
      canonicalTierId: "basic",
      id: "mercadopago_basic_month",
      providerPlanId: "provider_basic_month",
      price: { amount: 500, currency: "UYU" },
    });
    const operationLog: string[] = [];
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange({ targetPlanSnapshot: targetPlan })],
      operationLog,
      plans: [catalogPlan()],
    });
    const provider = createProviderPort(() => {
      operationLog.push("provider:applyPlanChange");
      return Promise.resolve({ applied: true });
    });

    const activation = await activatePendingPlanChange({
      currentSubscriptionId: "sub_current",
      renewalEvidence: { occurredAt: PERIOD_END, state: "renewed" },
      provider,
      store,
    });

    expect(activation.action).toBe("activated");
    expect(provider.calls).toEqual([{ subscriptionId: "sub_current", targetPlan }]);
    expect(operationLog.indexOf("provider:applyPlanChange")).toBeLessThan(
      operationLog.indexOf("moveMembershipToPlan"),
    );
  });

  it("marks a Pending Plan change failed at once when the provider ignores the change", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [catalogPlan()],
    });

    const activation = await activatePendingPlanChange({
      currentSubscriptionId: "sub_current",
      renewalEvidence: { occurredAt: PERIOD_END, state: "renewed" },
      provider: createProviderPort({
        applied: false,
        reason: "Mercado Pago kept charging 1000 instead of 500",
      }),
      store,
    });

    expect(activation).toMatchObject({
      action: "failed",
      membershipMoved: false,
      pendingPlanChange: {
        reason: "Mercado Pago kept charging 1000 instead of 500",
        status: "failed",
      },
    });
    expect(store.membershipMoves).toEqual([]);
  });

  it("retries a provider error like any other activation failure", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [catalogPlan()],
    });

    await expect(
      activatePendingPlanChange({
        currentSubscriptionId: "sub_current",
        renewalEvidence: { occurredAt: PERIOD_END, state: "renewed" },
        provider: createProviderPort(() => Promise.reject(new Error("provider timeout"))),
        store,
      }),
    ).rejects.toThrow("provider timeout");

    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      activationAttempts: 1,
      reason: "provider timeout",
      status: "pending",
    });
    expect(store.membershipMoves).toEqual([]);
  });

  it("does not activate a Pending Plan change before its effective time", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [catalogPlan()],
    });

    const activation = await activatePendingPlanChange({
      currentSubscriptionId: "sub_current",
      renewalEvidence: {
        occurredAt: new Date("2026-06-15T00:00:00.000Z"),
        state: "renewed",
      },
      provider: createProviderPort(),
      store,
    });

    expect(activation).toMatchObject({
      action: "skipped",
      membershipMoved: false,
    });
    expect(store.membershipMoves).toEqual([]);
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      subscriptionId: "sub_current",
    });
  });

  it("cancels a Pending Plan change when Current Subscription renewal fails", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      plans: [catalogPlan()],
    });

    const activation = await activatePendingPlanChange({
      currentSubscriptionId: "sub_current",
      renewalEvidence: {
        occurredAt: new Date("2026-07-01T00:00:00.000Z"),
        state: "failed",
      },
      provider: createProviderPort(),
      store,
    });

    expect(activation).toMatchObject({
      action: "canceled",
      membershipMoved: false,
    });
    expect(store.membershipMoves).toEqual([]);
    expect(store.pendingPlanChanges).toEqual(new Map());
    expect(store.ledger).toEqual([
      expect.objectContaining({
        canceledByUserId: null,
        reason: "renewal_failed",
        status: "canceled",
      }),
    ]);
  });

  it("answers activation failure with an error while retries remain", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      failMoveMembership: true,
      plans: [catalogPlan()],
    });

    await expect(
      activatePendingPlanChange({
        currentSubscriptionId: "sub_current",
        maxActivationAttempts: 3,
        renewalEvidence: { occurredAt: PERIOD_END, state: "renewed" },
        provider: createProviderPort(),
        store,
      }),
    ).rejects.toThrow("membership cache unavailable");

    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      activationAttempts: 1,
      reason: "membership cache unavailable",
      status: "pending",
    });
  });

  it("marks a Pending Plan change failed with its reason once provider retries run out", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      existingPendingPlanChanges: [pendingPlanChange()],
      failMoveMembership: true,
      plans: [catalogPlan()],
    });
    const activate = () =>
      activatePendingPlanChange({
        currentSubscriptionId: "sub_current",
        maxActivationAttempts: 3,
        renewalEvidence: { occurredAt: PERIOD_END, state: "renewed" },
        provider: createProviderPort(),
        store,
      });

    await expect(activate()).rejects.toThrow();
    await expect(activate()).rejects.toThrow();
    const lastDelivery = await activate();
    const afterFailure = await activate();

    expect(lastDelivery).toMatchObject({
      action: "failed",
      membershipMoved: false,
      pendingPlanChange: {
        activationAttempts: 3,
        reason: "membership cache unavailable",
        status: "failed",
      },
    });
    // A failed row is no longer pending, so later deliveries do not retry it.
    expect(afterFailure.action).toBe("skipped");
    expect(store.ledger).toHaveLength(1);
  });

  it("stores a missing Pending Plan change from provider-confirmed reconciliation evidence", async () => {
    const targetPlan = catalogPlan({
      id: "mercadopago_basic_year",
      providerPlanId: "provider_basic_year",
      billingCadence: "yearly",
      price: { amount: 29_000, currency: "UYU" },
    });
    const store = createStore({
      currentSubscription: currentSubscription(),
      plans: [catalogPlan(), targetPlan],
    });

    const reconciliation = await reconcileProviderConfirmedPlanChange({
      evidence: {
        currentSubscriptionId: "sub_current",
        direction: "downgrade",
        effectiveAt: PERIOD_END,
        membershipTarget: MEMBERSHIP_TARGET,
        paymentProvider: PAYMENT_PROVIDER,
        providerConfirmedPlanChangeId: "provider_basic_year",
        target: { planId: "provider_basic_year" },
      },
      store,
    });

    expect(reconciliation).toMatchObject({
      currentSubscriptionId: "sub_current",
      kind: "plan-change-reconciliation",
      providerConfirmedPlanChangeId: "provider_basic_year",
      status: "stored_pending",
    });
    expect(store.pendingPlanChanges.get("sub_current")).toMatchObject({
      providerConfirmedPlanChangeId: "provider_basic_year",
      targetPlanSnapshot: targetPlan,
    });
  });

  it("returns a clear reconciling state when missing Pending Plan change storage fails", async () => {
    const store = createStore({
      currentSubscription: currentSubscription(),
      failSavePendingPlanChange: true,
      plans: [catalogPlan()],
    });

    const reconciliation = await reconcileProviderConfirmedPlanChange({
      evidence: {
        currentSubscriptionId: "sub_current",
        direction: "downgrade",
        effectiveAt: PERIOD_END,
        membershipTarget: MEMBERSHIP_TARGET,
        paymentProvider: PAYMENT_PROVIDER,
        providerConfirmedPlanChangeId: "provider_basic_month",
        target: { planId: "provider_basic_month" },
      },
      store,
    });

    expect(reconciliation).toMatchObject({
      currentSubscriptionId: "sub_current",
      kind: "plan-change-reconciliation",
      providerConfirmedPlanChangeId: "provider_basic_month",
      reason: "database unavailable",
      status: "reconciling",
    });
    expect(store.pendingPlanChanges).toEqual(new Map());
  });

  it("returns a reconciling acceptance response when provider confirmation succeeds but Beztack persistence fails", async () => {
    const store = createStore({
      currentSubscription: currentSubscription({
        planId: "mercadopago_pro_month",
        providerPlanId: "provider_pro_month",
        canonicalTierId: "pro",
      }),
      failSavePendingPlanChange: true,
      plans: [
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          price: { amount: 5900, currency: "UYU" },
          tierRank: 2,
        }),
        catalogPlan(),
      ],
    });

    const acceptance = await acceptPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentAdapter: createPaymentAdapter(),
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: {
        tierId: "basic",
        billingCadence: "monthly",
      },
      store,
    });

    expect(acceptance).toMatchObject({
      direction: "downgrade",
      membershipMoved: false,
      providerConfirmedPlanChangeId: "provider_pending_change_1",
      reconciliationReason: "database unavailable",
      reconciliationStatus: "reconciling",
    });
    expect(acceptance.pendingPlanChange).toBeUndefined();
  });
});

describe("Plan change amounts in integer minor units", () => {
  async function previewUpgrade(options: {
    currency: string;
    basic: number;
    pro: number;
    charged?: number | null;
    daysLeft: number;
  }): Promise<PlanChangePreview> {
    const store = createStore({
      currentSubscription: currentSubscription({
        currentPeriodChargedAmount: options.charged ?? null,
      }),
      plans: [
        catalogPlan({ price: { amount: options.basic, currency: options.currency } }),
        catalogPlan({
          id: "mercadopago_pro_month",
          providerPlanId: "provider_pro_month",
          canonicalTierId: "pro",
          tierRank: 2,
          price: { amount: options.pro, currency: options.currency },
        }),
      ],
    });
    const MS_PER_DAY = 86_400_000;

    return previewPricedPlanChange({
      actor: AUTHORIZED_ACTOR,
      membershipTarget: MEMBERSHIP_TARGET,
      paymentProvider: PAYMENT_PROVIDER,
      paymentIntegrationId: PAYMENT_INTEGRATION_ID,
      target: { tierId: "pro", billingCadence: "monthly" },
      store,
      now: () => new Date(PERIOD_END.getTime() - options.daysLeft * MS_PER_DAY),
    });
  }

  it.each([
    // 15 of 30 days left: half of the current price is credited.
    { currency: "USD", basic: 2900, pro: 9900, credit: 1450, amount: 8450 },
    { currency: "UYU", basic: 129_000, pro: 399_000, credit: 64_500, amount: 334_500 },
    { currency: "JPY", basic: 900, pro: 2900, credit: 450, amount: 2450 },
    { currency: "KWD", basic: 9000, pro: 29_000, credit: 4500, amount: 24_500 },
  ])(
    "credits half of a $currency period without leaving integers",
    async ({ currency, basic, pro, credit, amount }) => {
      const preview = await previewUpgrade({ currency, basic, pro, daysLeft: 15 });

      expect(preview.firstPayment).toEqual({ amount, credit, currency, fullAmount: pro });
      expect(Number.isInteger(preview.firstPayment.credit)).toBe(true);
    },
  );

  it("rounds the credit to the nearest minor unit, ties away from zero", async () => {
    // 1000 * 7 / 30 = 233.33 -> 233; 1000 * 8 / 30 = 266.67 -> 267
    const sevenDays = await previewUpgrade({
      currency: "USD",
      basic: 1000,
      pro: 5000,
      daysLeft: 7,
    });
    const eightDays = await previewUpgrade({
      currency: "USD",
      basic: 1000,
      pro: 5000,
      daysLeft: 8,
    });

    expect(sevenDays.firstPayment).toMatchObject({ credit: 233, amount: 4767 });
    expect(eightDays.firstPayment).toMatchObject({ credit: 267, amount: 4733 });
  });

  it("credits the amount the provider reports, already in minor units", async () => {
    // The Mercado Pago adapter reports billingAmount in minor units: 9.99 USD is 999.
    const preview = await previewUpgrade({
      currency: "USD",
      basic: 2900,
      pro: 9900,
      charged: 999,
      daysLeft: 30,
    });

    expect(preview.firstPayment).toMatchObject({ credit: 999, amount: 8901 });
  });

  it("never credits more than the first Payment it discounts", async () => {
    const preview = await previewUpgrade({
      currency: "USD",
      basic: 2900,
      pro: 9900,
      charged: 50_000,
      daysLeft: 30,
    });

    expect(preview.firstPayment).toMatchObject({ credit: 9900, amount: 0 });
  });

  it("refuses a catalog price that is not an integer of minor units", async () => {
    // A catalog still on major units (9.99) would be charged 100 times too little.
    await expect(
      previewUpgrade({ currency: "USD", basic: 29.99, pro: 99.99, daysLeft: 15 }),
    ).rejects.toThrow(RangeError);
  });
});

describe("retryFailedPendingPlanChange", () => {
  const RETRIED_AT = new Date("2026-07-03T12:00:00.000Z");

  function failedChange(overrides: Partial<PendingPlanChangeRecord> = {}) {
    return pendingPlanChange({
      activationAttempts: 5,
      reason: "provider timeout",
      status: "failed",
      ...overrides,
    });
  }

  function retry(
    store: ReturnType<typeof createStore>,
    provider = createProviderPort(),
    actor = APP_ADMIN_ACTOR,
  ) {
    return retryFailedPendingPlanChange({
      actor,
      now: () => RETRIED_AT,
      pendingPlanChangeId: "pending_sub_current",
      provider,
      store,
    });
  }

  it("activates a failed change now: provider first, then the Membership", async () => {
    const store = createStore({ existingPendingPlanChanges: [failedChange()], plans: [] });
    const provider = createProviderPort();

    const activation = await retry(store, provider);

    expect(activation).toMatchObject({ action: "activated", membershipMoved: true });
    expect(provider.calls).toEqual([{ subscriptionId: "sub_current", targetPlan: catalogPlan() }]);
    expect(store.membershipMoves).toEqual([
      {
        membershipTarget: MEMBERSHIP_TARGET,
        paymentId: "admin-retry:pending_sub_current",
        subscriptionId: "sub_current",
        targetPlan: catalogPlan(),
      },
    ]);
    expect(store.ledger).toEqual([
      expect.objectContaining({
        id: "pending_sub_current",
        retriedAt: RETRIED_AT,
        retriedByUserId: "admin_1",
        status: "activated",
      }),
    ]);
  });

  it("puts it back to failed with the new reason, counting the attempt", async () => {
    const store = createStore({ existingPendingPlanChanges: [failedChange()], plans: [] });

    const activation = await retry(
      store,
      createProviderPort(() => Promise.reject(new Error("provider still down"))),
    );

    expect(activation).toMatchObject({
      action: "failed",
      membershipMoved: false,
      pendingPlanChange: {
        activationAttempts: 6,
        reason: "provider still down",
        status: "failed",
      },
    });
    expect(store.membershipMoves).toEqual([]);
  });

  it("keeps it failed when the provider ignores the change again", async () => {
    const store = createStore({ existingPendingPlanChanges: [failedChange()], plans: [] });

    const activation = await retry(
      store,
      createProviderPort({ applied: false, reason: "kept charging 1000" }),
    );

    expect(activation).toMatchObject({
      action: "failed",
      pendingPlanChange: { reason: "kept charging 1000", status: "failed" },
    });
  });

  it("refuses anyone who is not an App admin", async () => {
    const store = createStore({ existingPendingPlanChanges: [failedChange()], plans: [] });

    const error = await readRejectedPlanChangeError(
      retry(store, createProviderPort(), BILLING_MANAGER_ACTOR),
    );

    expect(error).toMatchObject({ code: "unauthorized_plan_change", statusCode: 403 });
    expect(store.ledger[0]?.status).toBe("failed");
  });

  it("refuses a change that is not failed, or that a newer request replaced", async () => {
    const notFailed = createStore({ existingPendingPlanChanges: [pendingPlanChange()], plans: [] });
    await expect(readRejectedPlanChangeError(retry(notFailed))).resolves.toMatchObject({
      code: "not_retryable",
      statusCode: 409,
    });

    const superseded = createStore({
      existingPendingPlanChanges: [failedChange(), pendingPlanChange({ id: "pending_newer" })],
      plans: [],
    });
    const provider = createProviderPort();
    await expect(readRejectedPlanChangeError(retry(superseded, provider))).resolves.toMatchObject({
      code: "not_retryable",
    });
    expect(provider.calls).toEqual([]);
  });
});
