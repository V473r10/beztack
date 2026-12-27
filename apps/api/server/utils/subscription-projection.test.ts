import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PendingPlanChangeRecord,
  PlanChangeCatalogPlan,
  PlanChangeProjectionStore,
} from "./plan-change";
import {
  type ProjectionPayment,
  type ProjectionSubscription,
  projectSubscriptionProviderEvent,
  type SubscriptionProjectionEventEnvelope,
  type SubscriptionProjectionProviderAdapter,
  type SubscriptionProjectionStore,
} from "./subscription-projection";

type StoredSubscription = Parameters<SubscriptionProjectionStore["upsertSubscription"]>[0];

type StoredPayment = Parameters<SubscriptionProjectionStore["upsertPayment"]>[0];

const FIRST_WEBHOOK_LOG_ID = 1;
const PRORATED_UPGRADE_AMOUNT = 250;
const FULL_UPGRADE_AMOUNT = 1000;
const ULTIMATE_PLAN: PlanChangeCatalogPlan = {
  id: "mercadopago_ultimate_month",
  paymentProvider: "mercadopago",
  providerPlanId: "provider_ultimate_month",
  canonicalTierId: "ultimate",
  tierRank: 3,
  billingCadence: "monthly",
  price: { amount: FULL_UPGRADE_AMOUNT, currency: "UYU" },
};
const PLAN_CHANGE_EFFECTIVE_AT = new Date("2026-06-01T00:00:00.000Z");

function catalogPlan(overrides: Partial<PlanChangeCatalogPlan> = {}): PlanChangeCatalogPlan {
  return {
    id: "mercadopago_basic_month",
    paymentProvider: "mercadopago",
    providerPlanId: "provider_basic_month",
    canonicalTierId: "basic",
    tierRank: 1,
    billingCadence: "monthly",
    price: { amount: 2900, currency: "UYU" },
    ...overrides,
  };
}

function pendingPlanChange(
  overrides: Partial<PendingPlanChangeRecord> = {},
): PendingPlanChangeRecord {
  return {
    id: "pending_sub_1",
    acceptedByUserId: "user_1",
    activationAttempts: 0,
    canceledByUserId: null,
    direction: "downgrade",
    effectiveAt: PLAN_CHANGE_EFFECTIVE_AT,
    membershipTarget: { type: "user", id: "user_1" },
    providerConfirmedPlanChangeId: "provider_pending_change_1",
    reason: null,
    retriedAt: null,
    retriedByUserId: null,
    status: "pending",
    subscriptionId: "sub_1",
    targetPlanSnapshot: catalogPlan(),
    ...overrides,
  };
}

function createStore(options?: {
  users?: string[];
  organizations?: string[];
  emailToUserId?: Record<string, string>;
  failSavePendingPlanChange?: boolean;
  pendingPlanChanges?: PendingPlanChangeRecord[];
  plans?: PlanChangeCatalogPlan[];
}): SubscriptionProjectionStore &
  PlanChangeProjectionStore & {
    subscriptions: Map<string, StoredSubscription>;
    payments: Map<string, StoredPayment>;
    userMemberships: Map<string, Record<string, unknown>>;
    organizationMemberships: Map<string, Record<string, unknown>>;
    webhookLogs: Map<string, { id: number; status: string | null }>;
    pendingPlanChanges: Map<string, PendingPlanChangeRecord>;
    planChangeMembershipMoves: Parameters<PlanChangeProjectionStore["moveMembershipToPlan"]>[0][];
  } {
  let nextLogId = FIRST_WEBHOOK_LOG_ID;
  const users = new Set(options?.users ?? []);
  const organizations = new Set(options?.organizations ?? []);
  const emailToUserId = options?.emailToUserId ?? {};
  const subscriptions = new Map<string, StoredSubscription>();
  const payments = new Map<string, StoredPayment>();
  const userMemberships = new Map<string, Record<string, unknown>>();
  const organizationMemberships = new Map<string, Record<string, unknown>>();
  const webhookLogs = new Map<string, { id: number; status: string | null }>();
  const pendingPlanChanges = new Map<string, PendingPlanChangeRecord>();
  const activatedPlanChanges = new Map<string, PendingPlanChangeRecord>();
  const planChangeMembershipMoves: Parameters<
    PlanChangeProjectionStore["moveMembershipToPlan"]
  >[0][] = [];
  for (const existingPendingPlanChange of options?.pendingPlanChanges ?? []) {
    pendingPlanChanges.set(existingPendingPlanChange.subscriptionId, existingPendingPlanChange);
  }

  return {
    subscriptions,
    payments,
    userMemberships,
    organizationMemberships,
    webhookLogs,
    pendingPlanChanges,
    planChangeMembershipMoves,
    cancelPendingPlanChange(subscriptionId, cancellation) {
      const canceledPendingPlanChange = pendingPlanChanges.get(subscriptionId) ?? null;
      pendingPlanChanges.delete(subscriptionId);
      return Promise.resolve(
        canceledPendingPlanChange && {
          ...canceledPendingPlanChange,
          canceledByUserId: cancellation.canceledByUserId,
          reason: cancellation.reason,
          status: "canceled" as const,
        },
      );
    },
    markPendingPlanChangeActivated(subscriptionId) {
      const activatedPendingPlanChange = pendingPlanChanges.get(subscriptionId) ?? null;
      pendingPlanChanges.delete(subscriptionId);
      const activated = activatedPendingPlanChange && {
        ...activatedPendingPlanChange,
        status: "activated" as const,
      };
      if (activated) {
        activatedPlanChanges.set(subscriptionId, activated);
      }
      return Promise.resolve(activated);
    },
    findLatestActivatedPlanChange(subscriptionId) {
      return Promise.resolve(activatedPlanChanges.get(subscriptionId) ?? null);
    },
    recordPendingPlanChangeActivationFailure(subscriptionId, failure) {
      const row = pendingPlanChanges.get(subscriptionId);
      if (!row) {
        return Promise.resolve(null);
      }
      row.activationAttempts += 1;
      row.reason = failure.error;
      if (row.activationAttempts >= failure.maxAttempts) {
        row.status = "failed";
        pendingPlanChanges.delete(subscriptionId);
      }
      return Promise.resolve(row);
    },
    findPendingPlanChange(subscriptionId) {
      return Promise.resolve(pendingPlanChanges.get(subscriptionId) ?? null);
    },
    listActiveVisiblePricingCatalogPlans(paymentProvider) {
      return Promise.resolve(
        (options?.plans ?? [catalogPlan()]).filter(
          (plan) => plan.paymentProvider === paymentProvider,
        ),
      );
    },
    findWebhookLogByEventKey(eventKey) {
      const log = webhookLogs.get(eventKey);
      return Promise.resolve(log ? { eventKey, ...log } : null);
    },
    createWebhookLog(input) {
      const log = { id: nextLogId, status: "received" };
      nextLogId += 1;
      webhookLogs.set(input.eventKey, log);
      return Promise.resolve({ eventKey: input.eventKey, ...log });
    },
    markWebhookLogReceived(id) {
      for (const log of webhookLogs.values()) {
        if (log.id === id) {
          log.status = "received";
        }
      }
      return Promise.resolve();
    },
    markWebhookLogProcessed(id) {
      for (const log of webhookLogs.values()) {
        if (log.id === id) {
          log.status = "processed";
        }
      }
      return Promise.resolve();
    },
    markWebhookLogFailed(id) {
      for (const log of webhookLogs.values()) {
        if (log.id === id) {
          log.status = "failed";
        }
      }
      return Promise.resolve();
    },
    findSubscriptionOwner(provider, subscriptionId) {
      const row = subscriptions.get(subscriptionId);
      return Promise.resolve(row?.provider === provider ? row : null);
    },
    findPlanTerms(provider, planId) {
      const plan = (options?.plans ?? [catalogPlan()]).find(
        (candidate) =>
          candidate.paymentProvider === provider &&
          (candidate.id === planId || candidate.providerPlanId === planId),
      );
      return Promise.resolve(plan ? { tier: plan.canonicalTierId, price: plan.price } : null);
    },
    upsertSubscription(input) {
      subscriptions.set(input.id, input);
      return Promise.resolve();
    },
    upsertPayment(input) {
      payments.set(input.id, input);
      return Promise.resolve();
    },
    findUserIdByEmail(email) {
      return Promise.resolve(emailToUserId[email] ?? null);
    },
    findMembershipSubscription(target) {
      const memberships =
        target.type === "organization" ? organizationMemberships : userMemberships;
      const id = memberships.get(target.id)?.subscriptionId;
      if (typeof id !== "string") {
        return Promise.resolve(null);
      }
      const stored = subscriptions.get(id);
      return Promise.resolve({
        id,
        status: stored?.status ?? null,
        metadata: stored?.metadata ?? null,
      });
    },
    userExists(userId) {
      return Promise.resolve(users.has(userId));
    },
    organizationExists(organizationId) {
      return Promise.resolve(organizations.has(organizationId));
    },
    updateUserMembership(userId, updates) {
      userMemberships.set(userId, updates);
      return Promise.resolve();
    },
    updateOrganizationMembership(organizationId, updates) {
      organizationMemberships.set(organizationId, updates);
      return Promise.resolve();
    },
    moveMembershipToPlan(input) {
      planChangeMembershipMoves.push(input);
      const updates = {
        subscriptionTier: input.targetPlan.canonicalTierId,
        subscriptionStatus: "active",
        subscriptionId: input.subscriptionId,
      };

      if (input.membershipTarget.type === "organization") {
        organizationMemberships.set(input.membershipTarget.id, {
          ...organizationMemberships.get(input.membershipTarget.id),
          ...updates,
        });
        return Promise.resolve();
      }

      userMemberships.set(input.membershipTarget.id, {
        ...userMemberships.get(input.membershipTarget.id),
        ...updates,
      });
      return Promise.resolve();
    },
    savePendingPlanChange(input) {
      if (options?.failSavePendingPlanChange) {
        throw new Error("database unavailable");
      }

      const savedPendingPlanChange: PendingPlanChangeRecord = {
        ...input,
        activationAttempts: 0,
        canceledByUserId: null,
        id: `pending_${input.subscriptionId}`,
        reason: null,
        retriedAt: null,
        retriedByUserId: null,
        status: "pending",
      };
      pendingPlanChanges.set(input.subscriptionId, savedPendingPlanChange);
      return Promise.resolve(savedPendingPlanChange);
    },
  };
}

function createProvider(options: {
  subscriptions?: Record<string, ProjectionSubscription>;
  payments?: Record<string, ProjectionPayment>;
}): SubscriptionProjectionProviderAdapter {
  return {
    provider: "mercadopago",
    getSubscription: vi.fn((id) => Promise.resolve(options.subscriptions?.[id] ?? null)),
    getPayment: vi.fn((id) => Promise.resolve(options.payments?.[id] ?? null)),
    adjustSubscriptionAmount: vi.fn(() => Promise.resolve()),
    applyPlanChange: vi.fn(() => Promise.resolve({ applied: true as const })),
    cancelSubscription: vi.fn(() => Promise.resolve()),
  };
}

function storedSubscription(overrides: Partial<StoredSubscription> = {}): StoredSubscription {
  return {
    id: "sub_old",
    provider: "mercadopago",
    providerSubscriptionId: "sub_old",
    userId: "user_1",
    organizationId: null,
    planId: null,
    status: "authorized",
    externalReference: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: null,
    metadata: null,
    ...overrides,
  };
}

function subscriptionEnvelope(
  overrides: Partial<SubscriptionProjectionEventEnvelope> = {},
): SubscriptionProjectionEventEnvelope {
  return {
    provider: "mercadopago",
    eventId: "evt_sub_1",
    eventType: "subscription_preapproval.updated",
    action: "updated",
    resourceType: "subscription",
    resourceId: "sub_1",
    rawPayload: { id: "evt_sub_1", type: "subscription_preapproval" },
    ...overrides,
  };
}

function paymentEnvelope(
  overrides: Partial<SubscriptionProjectionEventEnvelope> = {},
): SubscriptionProjectionEventEnvelope {
  return {
    provider: "mercadopago",
    eventId: "evt_pay_1",
    eventType: "payment.updated",
    action: "updated",
    resourceType: "payment",
    resourceId: "pay_1",
    rawPayload: { id: "evt_pay_1", type: "payment" },
    ...overrides,
  };
}

describe("projectSubscriptionProviderEvent", () => {
  it("projects provider Subscription state to the User Membership target", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "plan_pro",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
            billingInterval: "month",
            billingFrequency: 12,
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(outcome.status).toBe("processed");
    expect(store.subscriptions.get("sub_1")).toMatchObject({
      id: "sub_1",
      provider: "mercadopago",
      providerSubscriptionId: "sub_1",
      userId: "user_1",
      organizationId: null,
      status: "authorized",
    });
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionBillingCadence: "yearly",
      subscriptionStatus: "active",
      subscriptionTier: "pro",
      subscriptionValidUntil: new Date("2026-06-01T00:00:00.000Z"),
    });
  });

  it("tells a processed event's Membership change to whoever follows it, once", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "plan_pro",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
          metadata: { userId: "user_1", tier: "pro", billingInterval: "month" },
        },
      },
    });
    const onMembershipChange = vi.fn(async () => undefined);
    const dependencies = { store, provider, subscriptionMode: "user" as const, onMembershipChange };

    await projectSubscriptionProviderEvent(subscriptionEnvelope(), dependencies);
    const duplicate = await projectSubscriptionProviderEvent(subscriptionEnvelope(), dependencies);

    expect(duplicate.status).toBe("duplicate");
    expect(onMembershipChange).toHaveBeenCalledOnce();
    expect(onMembershipChange).toHaveBeenCalledWith(expect.objectContaining({ userId: "user_1" }));
  });

  it("handles approved prorated upgrade payments once", async () => {
    const store = createStore({ users: ["user_1"], plans: [ULTIMATE_PLAN] });
    await store.upsertSubscription(storedSubscription());
    const provider = createProvider({
      subscriptions: {
        sub_new: {
          id: "sub_new",
          rawStatus: "authorized",
          productId: "plan_ultimate",
          productName: "Ultimate",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "ultimate",
          },
        },
      },
      payments: {
        pay_1: {
          id: "pay_1",
          status: "approved",
          amount: PRORATED_UPGRADE_AMOUNT,
          currency: "UYU",
          payerEmail: "user@example.com",
          subscriptionId: "sub_new",
          metadata: {
            userId: "user_1",
            tier: "ultimate",
            fullAmount: FULL_UPGRADE_AMOUNT,
            previousSubscriptionId: "sub_old",
            targetPlanId: ULTIMATE_PLAN.id,
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(paymentEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(outcome.status).toBe("processed");
    expect(provider.adjustSubscriptionAmount).toHaveBeenCalledWith(
      "sub_new",
      FULL_UPGRADE_AMOUNT,
      "UYU",
    );
    expect(provider.cancelSubscription).toHaveBeenCalledWith("sub_old", true);
    expect(store.payments.get("pay_1")).toMatchObject({
      id: "pay_1",
      status: "approved",
      subscriptionId: "sub_new",
    });
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_new",
      subscriptionStatus: "active",
      subscriptionTier: "ultimate",
    });
  });

  describe("a Subscription that is not the one in force", () => {
    /** `current` is active and holds the Membership; `other` then reports `otherStatus`. */
    async function membershipAfter(
      current: ProjectionSubscription,
      other: ProjectionSubscription,
      between: ProjectionSubscription[] = [],
    ) {
      const store = createStore({ users: ["user_1"] });
      const all = [current, ...between, other];
      const provider = createProvider({
        subscriptions: Object.fromEntries(all.map((entry) => [entry.id, entry])),
      });
      for (const [index, entry] of [...between, current, other].entries()) {
        await projectSubscriptionProviderEvent(
          subscriptionEnvelope({ eventId: `evt_${index}`, resourceId: entry.id }),
          {
            store,
            provider,
            subscriptionMode: "user",
            now: () => new Date("2026-05-15T00:00:00.000Z"),
          },
        );
      }
      return store.userMemberships.get("user_1");
    }

    const sub = (
      id: string,
      rawStatus: string,
      tier: string,
      previousSubscriptionId?: string,
    ): ProjectionSubscription => ({
      id,
      rawStatus,
      customerEmail: "user@example.com",
      currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
      metadata: { userId: "user_1", tier, previousSubscriptionId },
    });

    it("cannot undo the last of several Upgrades (A, B, C) when A reports late", async () => {
      const membership = await membershipAfter(
        sub("sub_c", "authorized", "ultimate", "sub_b"),
        sub("sub_a", "cancelled", "basic"),
        [sub("sub_b", "authorized", "pro", "sub_a")],
      );

      expect(membership).toMatchObject({
        subscriptionId: "sub_c",
        subscriptionStatus: "active",
        subscriptionTier: "ultimate",
      });
    });

    it("cannot undo a newer checkout that names no previous Subscription (Polar)", async () => {
      const membership = await membershipAfter(
        sub("sub_new", "active", "pro"),
        sub("sub_ended", "canceled", "basic"),
      );

      expect(membership).toMatchObject({
        subscriptionId: "sub_new",
        subscriptionStatus: "active",
        subscriptionTier: "pro",
      });
    });
  });

  describe("an Upgrade paid through a second Subscription", () => {
    const PERIOD_END = new Date("2026-06-01T00:00:00.000Z");
    const PAID_PRO = {
      subscriptionId: "sub_old",
      subscriptionStatus: "active",
      subscriptionTier: "pro",
    };

    /** A user on Pro (`sub_old`) who accepted an Upgrade to Ultimate (`sub_new`). */
    async function upgradeWorld() {
      const store = createStore({ users: ["user_1"] });
      const subscriptions: Record<string, ProjectionSubscription> = {
        sub_old: {
          id: "sub_old",
          rawStatus: "authorized",
          customerEmail: "user@example.com",
          currentPeriodEnd: PERIOD_END,
          metadata: { userId: "user_1", tier: "pro" },
        },
        sub_new: {
          id: "sub_new",
          rawStatus: "pending",
          customerEmail: "user@example.com",
          currentPeriodEnd: PERIOD_END,
          metadata: {
            userId: "user_1",
            tier: "ultimate",
            fullAmount: FULL_UPGRADE_AMOUNT,
            previousSubscriptionId: "sub_old",
          },
        },
      };
      const provider = createProvider({
        subscriptions,
        payments: {
          pay_1: {
            id: "pay_1",
            status: "approved",
            amount: PRORATED_UPGRADE_AMOUNT,
            currency: "UYU",
            payerEmail: "user@example.com",
            subscriptionId: "sub_new",
            metadata: subscriptions.sub_new.metadata,
          },
        },
      });
      const dependencies = {
        store,
        provider,
        subscriptionMode: "user" as const,
        now: () => new Date("2026-05-15T00:00:00.000Z"),
      };
      let events = 0;
      const receive = (resourceId: string, rawStatus: string) => {
        events += 1;
        subscriptions[resourceId].rawStatus = rawStatus;
        return projectSubscriptionProviderEvent(
          subscriptionEnvelope({ eventId: `evt_${events}`, resourceId }),
          dependencies,
        );
      };
      await receive("sub_old", "authorized");
      return { dependencies, provider, receive, store };
    }

    it("keeps the paid Membership while the first Payment is pending", async () => {
      const { provider, receive, store } = await upgradeWorld();

      const outcome = await receive("sub_new", "pending");

      expect(outcome.status).toBe("processed");
      expect(store.subscriptions.get("sub_new")).toMatchObject({ status: "pending" });
      expect(store.userMemberships.get("user_1")).toMatchObject(PAID_PRO);
      expect(provider.cancelSubscription).not.toHaveBeenCalled();
    });

    it("keeps the paid Membership when the Upgrade is canceled without being paid", async () => {
      const { provider, receive, store } = await upgradeWorld();

      await receive("sub_new", "pending");
      await receive("sub_new", "cancelled");

      expect(store.userMemberships.get("user_1")).toMatchObject(PAID_PRO);
      expect(provider.cancelSubscription).not.toHaveBeenCalled();
    });

    it("keeps the paid Upgrade when the previous Subscription reports its own cancellation", async () => {
      const { dependencies, provider, receive, store } = await upgradeWorld();
      await receive("sub_new", "authorized");
      await projectSubscriptionProviderEvent(paymentEnvelope(), dependencies);
      expect(provider.cancelSubscription).toHaveBeenCalledExactlyOnceWith("sub_old", true);

      await receive("sub_old", "cancelled");

      expect(store.subscriptions.get("sub_old")).toMatchObject({ status: "cancelled" });
      expect(store.userMemberships.get("user_1")).toMatchObject({
        subscriptionId: "sub_new",
        subscriptionStatus: "active",
        subscriptionTier: "ultimate",
      });
    });

    it("still ends the Membership when the upgraded Subscription itself is canceled", async () => {
      const { receive, store } = await upgradeWorld();
      await receive("sub_new", "authorized");

      await receive("sub_new", "cancelled");

      expect(store.userMemberships.get("user_1")).toMatchObject({
        subscriptionId: "sub_new",
        subscriptionStatus: "canceled",
      });
    });
  });

  it("does not use provider downgrade metadata as Membership source of truth", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "plan_basic",
          productName: "Basic",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "basic",
            proratedDowngrade: true,
            previousTier: "pro",
            previousSubscriptionId: "sub_pro",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({
        eventId: "evt_down_metadata",
        resourceId: "sub_1",
      }),
      {
        store,
        provider,
        subscriptionMode: "user",
      },
    );

    expect(outcome.status).toBe("processed");
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
      subscriptionTier: "basic",
    });
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
  });

  it("returns duplicate without repeating provider follow-up writes", async () => {
    const store = createStore({ users: ["user_1"], plans: [ULTIMATE_PLAN] });
    await store.upsertSubscription(storedSubscription());
    const provider = createProvider({
      subscriptions: {
        sub_new: {
          id: "sub_new",
          rawStatus: "authorized",
          productId: "plan_ultimate",
          productName: "Ultimate",
          customerEmail: "user@example.com",
          metadata: {
            userId: "user_1",
            tier: "ultimate",
          },
        },
      },
      payments: {
        pay_1: {
          id: "pay_1",
          status: "approved",
          amount: PRORATED_UPGRADE_AMOUNT,
          currency: "UYU",
          payerEmail: "user@example.com",
          subscriptionId: "sub_new",
          metadata: {
            userId: "user_1",
            tier: "ultimate",
            fullAmount: FULL_UPGRADE_AMOUNT,
            previousSubscriptionId: "sub_old",
            targetPlanId: ULTIMATE_PLAN.id,
          },
        },
      },
    });

    const first = await projectSubscriptionProviderEvent(paymentEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });
    const second = await projectSubscriptionProviderEvent(paymentEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(first.status).toBe("processed");
    expect(second.status).toBe("duplicate");
    expect(provider.adjustSubscriptionAmount).toHaveBeenCalledTimes(1);
    expect(provider.cancelSubscription).toHaveBeenCalledTimes(1);
  });

  it("persists Subscription evidence and warns when the Membership target is missing", async () => {
    const store = createStore();
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "plan_pro",
          productName: "Pro",
          customerEmail: "missing@example.com",
          metadata: {
            userId: "missing_user",
            tier: "pro",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(outcome.status).toBe("processed");
    expect(outcome.warnings).toContain(
      "Membership target could not be resolved for Subscription sub_1",
    );
    expect(store.subscriptions.get("sub_1")).toMatchObject({
      id: "sub_1",
      userId: null,
      organizationId: null,
      status: "authorized",
    });
    expect(store.userMemberships.size).toBe(0);
  });

  it("uses current provider state for out-of-order events", async () => {
    const store = createStore({ organizations: ["org_1"] });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "plan_ultimate",
          productName: "Ultimate",
          customerEmail: "owner@example.com",
          currentPeriodEnd: new Date("2026-06-01T00:00:00.000Z"),
          metadata: {
            organizationId: "org_1",
            tier: "ultimate",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({
        eventId: "evt_old_created",
        action: "created",
        eventType: "subscription_preapproval.created",
        rawPayload: { id: "evt_old_created", action: "created" },
      }),
      {
        store,
        provider,
        subscriptionMode: "organization",
      },
    );

    expect(outcome.status).toBe("processed");
    expect(store.organizationMemberships.get("org_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
      subscriptionTier: "ultimate",
    });
  });

  it("skips Subscription webhooks when the provider boundary hides the Subscription", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({ subscriptions: {} });

    const outcome = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({ resourceId: "sub_cross_app" }),
      {
        store,
        provider,
        subscriptionMode: "user",
      },
    );

    expect(outcome.status).toBe("skipped");
    expect(outcome.warnings).toContain("Provider Subscription sub_cross_app was not found");
    expect(store.subscriptions.size).toBe(0);
    expect(store.userMemberships.size).toBe(0);
  });

  it("does not apply approved payment follow-ups when the related Subscription cannot be verified", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({
      subscriptions: {},
      payments: {
        pay_1: {
          id: "pay_1",
          status: "approved",
          amount: PRORATED_UPGRADE_AMOUNT,
          currency: "UYU",
          payerEmail: "user@example.com",
          subscriptionId: "sub_cross_app",
          metadata: {
            userId: "user_1",
            tier: "ultimate",
            fullAmount: FULL_UPGRADE_AMOUNT,
            previousSubscriptionId: "sub_old",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(paymentEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(outcome.status).toBe("processed");
    expect(provider.adjustSubscriptionAmount).not.toHaveBeenCalled();
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(store.subscriptions.size).toBe(0);
    expect(store.userMemberships.size).toBe(0);
    expect(store.payments.get("pay_1")).toMatchObject({
      id: "pay_1",
      subscriptionId: null,
    });
  });

  it("reconciles provider-confirmed Plan change evidence into missing Pending state", async () => {
    const targetPlan = catalogPlan({
      id: "mercadopago_basic_year",
      providerPlanId: "provider_basic_year",
      billingCadence: "yearly",
      price: { amount: 29_000, currency: "UYU" },
    });
    const store = createStore({
      users: ["user_1"],
      plans: [targetPlan],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
            direction: "downgrade",
            targetPlanId: "provider_basic_year",
            providerConfirmedPlanChangeId: "provider_basic_year",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    });

    expect(outcome.status).toBe("processed");
    expect(outcome.touched.pendingPlanChangeId).toBe("pending_sub_1");
    expect(store.pendingPlanChanges.get("sub_1")).toMatchObject({
      providerConfirmedPlanChangeId: "provider_basic_year",
      targetPlanSnapshot: targetPlan,
    });
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionTier: "pro",
    });
  });

  it("surfaces a reconciling Plan change warning when missing Pending state cannot be stored", async () => {
    const store = createStore({
      users: ["user_1"],
      failSavePendingPlanChange: true,
      plans: [catalogPlan({ providerPlanId: "provider_basic_year" })],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
            direction: "downgrade",
            targetPlanId: "provider_basic_year",
            providerConfirmedPlanChangeId: "provider_basic_year",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({ eventId: "evt_sub_reconciling" }),
      {
        store,
        provider,
        subscriptionMode: "user",
        planChangeStore: store,
        now: () => PLAN_CHANGE_EFFECTIVE_AT,
      },
    );

    expect(outcome.status).toBe("processed");
    expect(outcome.warnings).toContain(
      "Plan change provider_basic_year is still reconciling: database unavailable",
    );
    expect(store.pendingPlanChanges).toEqual(new Map());
  });

  it("activates a Pending Plan change at renewal through the Plan change Module", async () => {
    const acceptedTargetSnapshot = catalogPlan({
      id: "mercadopago_basic_year",
      providerPlanId: "provider_basic_year",
      billingCadence: "yearly",
      price: { amount: 29_000, currency: "UYU" },
    });
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange({ targetPlanSnapshot: acceptedTargetSnapshot })],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    });

    expect(outcome.status).toBe("processed");
    expect(outcome.touched.pendingPlanChangeId).toBe("pending_sub_1");
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
      subscriptionTier: "basic",
    });
    expect(store.planChangeMembershipMoves).toEqual([
      {
        membershipTarget: { type: "user", id: "user_1" },
        paymentId: "renewal:sub_1",
        subscriptionId: "sub_1",
        targetPlan: acceptedTargetSnapshot,
      },
    ]);
    expect(provider.applyPlanChange).toHaveBeenCalledWith({
      subscriptionId: "sub_1",
      targetPlan: acceptedTargetSnapshot,
    });
    expect(store.pendingPlanChanges).toEqual(new Map());
  });

  it("marks the Pending Plan change failed when the provider ignores the change", async () => {
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange()],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: { userId: "user_1", tier: "pro" },
        },
      },
    });
    vi.mocked(provider.applyPlanChange).mockResolvedValueOnce({
      applied: false,
      reason: "Mercado Pago kept charging 1000 instead of 500",
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    });

    expect(outcome.status).toBe("processed");
    expect(store.planChangeMembershipMoves).toEqual([]);
    expect(outcome.warnings).toContain(
      "Pending Plan change pending_sub_1 failed to activate after 1 attempts: Mercado Pago kept charging 1000 instead of 500",
    );
  });

  it("keeps the activated tier on later webhooks while the provider still reports the old one", async () => {
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange()],
    });
    // The provider charges the Basic amount but its `tier` metadata still says
    // Pro: Mercado Pago cannot rewrite it with the amount change, and Polar
    // keeps checkout metadata across a product change.
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: { userId: "user_1", tier: "pro" },
        },
      },
    });
    const dependencies = {
      store,
      provider,
      subscriptionMode: "user" as const,
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    };

    await projectSubscriptionProviderEvent(subscriptionEnvelope(), dependencies);
    const nextRenewal = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({ eventId: "evt_sub_2", deliveryId: "delivery_2" }),
      dependencies,
    );

    expect(nextRenewal.status).toBe("processed");
    expect(store.userMemberships.get("user_1")).toMatchObject({ subscriptionTier: "basic" });
  });

  it("answers a failed activation with a failed outcome so the provider retries", async () => {
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange()],
    });
    store.moveMembershipToPlan = () => Promise.reject(new Error("membership cache unavailable"));
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "authorized",
          productId: "provider_pro_month",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: { userId: "user_1", tier: "pro" },
        },
      },
    });
    const dependencies = {
      store,
      provider,
      subscriptionMode: "user" as const,
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    };

    const first = await projectSubscriptionProviderEvent(subscriptionEnvelope(), dependencies);

    expect(first.status).toBe("failed");
    expect(store.pendingPlanChanges.get("sub_1")).toMatchObject({
      activationAttempts: 1,
      status: "pending",
    });

    // The same delivery is retried until the attempts run out.
    let last = first;
    for (let attempt = 2; attempt <= 5; attempt += 1) {
      last = await projectSubscriptionProviderEvent(subscriptionEnvelope(), dependencies);
    }

    expect(last.status).toBe("processed");
    expect(last.warnings).toContain(
      "Pending Plan change pending_sub_1 failed to activate after 5 attempts: membership cache unavailable",
    );
    expect(store.pendingPlanChanges).toEqual(new Map());
  });

  it("cancels a Pending Plan change when the Current Subscription is canceled", async () => {
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange()],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "canceled",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
      planChangeStore: store,
      now: () => PLAN_CHANGE_EFFECTIVE_AT,
    });

    expect(outcome.status).toBe("processed");
    expect(outcome.touched.pendingPlanChangeId).toBe("pending_sub_1");
    expect(store.planChangeMembershipMoves).toEqual([]);
    expect(store.pendingPlanChanges).toEqual(new Map());
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "canceled",
      subscriptionTier: "pro",
    });
  });

  it("cancels a Pending Plan change when renewal evidence is failed", async () => {
    const store = createStore({
      users: ["user_1"],
      pendingPlanChanges: [pendingPlanChange()],
    });
    const provider = createProvider({
      subscriptions: {
        sub_1: {
          id: "sub_1",
          rawStatus: "past_due",
          productId: "provider_pro_month",
          productName: "Pro",
          customerEmail: "user@example.com",
          currentPeriodEnd: new Date("2026-07-01T00:00:00.000Z"),
          metadata: {
            userId: "user_1",
            tier: "pro",
          },
        },
      },
    });

    const outcome = await projectSubscriptionProviderEvent(
      subscriptionEnvelope({ eventId: "evt_sub_failed" }),
      {
        store,
        provider,
        subscriptionMode: "user",
        planChangeStore: store,
        now: () => PLAN_CHANGE_EFFECTIVE_AT,
      },
    );

    expect(outcome.status).toBe("processed");
    expect(outcome.touched.pendingPlanChangeId).toBe("pending_sub_1");
    expect(store.planChangeMembershipMoves).toEqual([]);
    expect(store.pendingPlanChanges).toEqual(new Map());
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "past_due",
      subscriptionTier: "pro",
    });
  });

  it("keeps failed events retryable", async () => {
    const store = createStore({ users: ["user_1"] });
    const provider = createProvider({ subscriptions: {} });
    vi.mocked(provider.getSubscription)
      .mockRejectedValueOnce(new Error("provider unavailable"))
      .mockResolvedValueOnce({
        id: "sub_1",
        rawStatus: "authorized",
        productId: "plan_pro",
        customerEmail: "user@example.com",
        metadata: {
          userId: "user_1",
          tier: "pro",
        },
      });

    const first = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });
    const second = await projectSubscriptionProviderEvent(subscriptionEnvelope(), {
      store,
      provider,
      subscriptionMode: "user",
    });

    expect(first.status).toBe("failed");
    expect(second.status).toBe("processed");
    expect(provider.getSubscription).toHaveBeenCalledTimes(2);
    expect(store.userMemberships.get("user_1")).toMatchObject({
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
      subscriptionTier: "pro",
    });
  });
});

describe("follow-ups of an approved Payment", () => {
  type Mode = "user" | "organization";

  function setup(mode: Mode, paymentMetadata: Record<string, unknown> = {}) {
    const owner = mode === "user" ? { userId: "user_1" } : { organizationId: "org_1" };
    const metadata = { ...owner, tier: "ultimate" };
    const store = createStore({
      users: ["user_1", "user_2"],
      organizations: ["org_1", "org_2"],
      plans: [ULTIMATE_PLAN],
    });
    const provider = createProvider({
      subscriptions: { sub_new: { id: "sub_new", rawStatus: "authorized", metadata } },
      payments: {
        pay_1: {
          id: "pay_1",
          status: "approved",
          amount: PRORATED_UPGRADE_AMOUNT,
          currency: "UYU",
          subscriptionId: "sub_new",
          metadata: {
            ...metadata,
            fullAmount: FULL_UPGRADE_AMOUNT,
            previousSubscriptionId: "sub_old",
            targetPlanId: ULTIMATE_PLAN.id,
            ...paymentMetadata,
          },
        },
      },
    });
    const project = () =>
      projectSubscriptionProviderEvent(paymentEnvelope(), {
        store,
        provider,
        subscriptionMode: mode,
      });
    return { project, provider, store };
  }

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const OWNERS = {
    user: {
      same: { userId: "user_1", organizationId: null },
      other: { userId: "user_2", organizationId: null },
    },
    organization: {
      same: { userId: null, organizationId: "org_1" },
      other: { userId: null, organizationId: "org_2" },
    },
  };

  for (const mode of ["user", "organization"] as const) {
    it(`cancels the previous Subscription of the same ${mode}`, async () => {
      const { project, provider, store } = setup(mode);
      await store.upsertSubscription(storedSubscription(OWNERS[mode].same));

      const outcome = await project();

      expect(provider.cancelSubscription).toHaveBeenCalledWith("sub_old", true);
      expect(outcome).toMatchObject({
        status: "processed",
        touched: { canceledSubscriptionId: "sub_old" },
        warnings: [],
      });
    });

    it(`keeps a previous Subscription of another ${mode}, and settles the event`, async () => {
      const { project, provider, store } = setup(mode);
      await store.upsertSubscription(storedSubscription(OWNERS[mode].other));

      const outcome = await project();

      expect(provider.cancelSubscription).not.toHaveBeenCalled();
      expect(outcome.status).toBe("processed");
      expect(outcome.touched.canceledSubscriptionId).toBeUndefined();
      expect(outcome.warnings).toHaveLength(1);
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect((await project()).status).toBe("duplicate");
    });
  }

  it.each([
    ["is not stored", null],
    ["has no stored owner", storedSubscription({ userId: null })],
    ["belongs to another Payment provider", storedSubscription({ provider: "polar" })],
  ])("keeps a previous Subscription that %s", async (_case, stored) => {
    const { project, provider, store } = setup("user");
    if (stored) {
      await store.upsertSubscription(stored);
    }

    const outcome = await project();

    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(outcome.status).toBe("processed");
  });

  it.each([
    ["the plan's own id", ULTIMATE_PLAN.id],
    ["the provider's plan id", ULTIMATE_PLAN.providerPlanId],
  ])("sets the renewal price of the catalog plan named by %s", async (_case, targetPlanId) => {
    const { project, provider } = setup("user", {
      previousSubscriptionId: undefined,
      targetPlanId,
    });

    const outcome = await project();

    expect(provider.adjustSubscriptionAmount).toHaveBeenCalledWith(
      "sub_new",
      FULL_UPGRADE_AMOUNT,
      "UYU",
    );
    expect(outcome.warnings).toEqual([]);
  });

  it.each([
    ["differs from the catalog price", { fullAmount: 1 }],
    ["is not a whole amount", { fullAmount: 0.5 }],
    ["names no plan", { targetPlanId: undefined }],
    ["names an unknown plan", { targetPlanId: "plan_missing" }],
    ["names a plan of another tier", { tier: "basic" }],
  ])("leaves the renewal price alone when the amount %s", async (_case, metadata) => {
    const { project, provider, store } = setup("user", metadata);
    await store.upsertSubscription(storedSubscription());

    const outcome = await project();

    expect(provider.adjustSubscriptionAmount).not.toHaveBeenCalled();
    expect(provider.cancelSubscription).toHaveBeenCalledWith("sub_old", true);
    expect(outcome.status).toBe("processed");
    expect(outcome.warnings).toHaveLength(1);
  });

  it("leaves the renewal price alone when the Payment is in another currency", async () => {
    const { project, provider, store } = setup("user");
    const payment = await provider.getPayment("pay_1");
    vi.mocked(provider.getPayment).mockResolvedValue(payment && { ...payment, currency: "USD" });
    await store.upsertSubscription(storedSubscription());

    await project();

    expect(provider.adjustSubscriptionAmount).not.toHaveBeenCalled();
  });

  it("logs a refused follow-up without the customer or the ids the metadata named", async () => {
    const { project, store } = setup("user", { fullAmount: 1 });
    await store.upsertSubscription(storedSubscription(OWNERS.user.other));

    await project();

    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain("sub_new");
    expect(logged).not.toMatch(/user_|sub_old|@/);
  });
});
