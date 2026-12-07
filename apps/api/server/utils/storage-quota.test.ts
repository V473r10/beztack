import { describe, expect, it } from "vitest";
import type { MembershipInfo } from "./membership";
import {
  getStorageQuota,
  getStorageQuotaChange,
  type StorageQuotaDependencies,
  tierContributor,
} from "./storage-quota";
import { planLimitsSchema } from "./plan-limits";

const GIB = 1024 ** 3;

const CATALOG: Record<string, Record<string, number>> = {
  free: { users: 1, storageBytes: 1 * GIB },
  basic: { users: 5, storageBytes: 10 * GIB },
  pro: { users: 50, storageBytes: 100 * GIB },
  ultimate: { users: -1, storageBytes: -1 },
};

type Membership = Pick<MembershipInfo, "tier" | "billingCadence">;

/** A world with one Pricing catalog and the given Memberships, keyed `user:<id>` or `org:<id>`. */
function world(options: {
  subscriptionMode: "user" | "organization";
  memberships?: Record<string, Membership>;
  catalog?: Record<string, Record<string, number>>;
}): StorageQuotaDependencies {
  const catalog = options.catalog ?? CATALOG;
  return {
    contributors: [
      tierContributor({
        subscriptionMode: options.subscriptionMode,
        async membershipOf({ userId, organizationId }) {
          const key = organizationId ? `org:${organizationId}` : `user:${userId}`;
          return options.memberships?.[key] ?? { tier: "free", billingCadence: null };
        },
        async tierPlanOf(tier) {
          const limits = catalog[tier];
          return limits ? { id: `plan_${tier}`, limits } : null;
        },
      }),
    ],
  };
}

describe("a File owner's Storage quota", () => {
  it("is the free tier's storageBytes for a user with no Subscription", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({ subscriptionMode: "user" }),
    );

    expect(quota.bytes).toBe(1 * GIB);
    expect(quota.contributions).toEqual([
      { kind: "tier", id: "free", source: "plan_free", bytes: 1 * GIB },
    ]);
  });

  it("counts organization-owned Files against the organization's Membership", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "organization", id: "org_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "organization",
        memberships: {
          "org:org_1": { tier: "pro", billingCadence: "monthly" },
          "user:user_1": { tier: "basic", billingCadence: "monthly" },
        },
      }),
    );

    expect(quota.bytes).toBe(100 * GIB);
  });

  it("counts user-owned Files only against the user's own Membership, never their organization's", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "organization",
        memberships: { "org:org_1": { tier: "pro", billingCadence: "monthly" } },
      }),
    );

    expect(quota.contributions).toEqual([
      { kind: "tier", id: "free", source: "plan_free", bytes: 1 * GIB },
    ]);
  });

  it("gives an organization the free tier when users, not organizations, subscribe", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "organization", id: "org_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "user",
        memberships: { "user:user_1": { tier: "pro", billingCadence: "monthly" } },
      }),
    );

    expect(quota.bytes).toBe(1 * GIB);
  });

  it("uses the tier an Admin tier override sets, as Membership reports it", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "user",
        // getMembershipInfo answers the override's tier in place of the Subscription's.
        memberships: { "user:user_1": { tier: "basic", billingCadence: null } },
      }),
    );

    expect(quota.bytes).toBe(10 * GIB);
  });

  it("is unlimited when a tier declares -1", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "user",
        memberships: { "user:user_1": { tier: "ultimate", billingCadence: "yearly" } },
      }),
    );

    expect(quota.bytes).toBeNull();
    expect(quota.contributions).toEqual([
      { kind: "tier", id: "ultimate", source: "plan_ultimate", bytes: "unlimited" },
    ]);
  });

  it.each([
    ["no storageBytes", { users: 1 }],
    ["a negative storageBytes", { storageBytes: -5 }],
    ["a fractional storageBytes", { storageBytes: 1.5 }],
  ])("grants 0 bytes when the tier's catalog row has %s", async (_case, limits) => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({ subscriptionMode: "user", catalog: { free: limits } }),
    );

    expect(quota.bytes).toBe(0);
  });

  it("grants 0 bytes when the catalog has no row for the tier", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({ subscriptionMode: "user", catalog: {} }),
    );

    expect(quota.bytes).toBe(0);
  });

  it("adds a new kind of contribution without any change to callers", async () => {
    const tierOnly = world({
      subscriptionMode: "organization",
      memberships: { "org:org_1": { tier: "basic", billingCadence: "monthly" } },
    });
    const seat = async () => [{ kind: "seat", id: "seat_1", bytes: 5 * GIB }];

    const quota = await getStorageQuota(
      { owner: { type: "organization", id: "org_1" }, actorUserId: "user_1" },
      { contributors: [...(tierOnly.contributors ?? []), seat] },
    );

    expect(quota.bytes).toBe(15 * GIB);
    expect(quota.contributions).toEqual([
      { kind: "tier", id: "basic", source: "plan_basic", bytes: 10 * GIB },
      { kind: "seat", id: "seat_1", bytes: 5 * GIB },
    ]);
  });

  it("is unlimited when any one contribution is", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      {
        contributors: [
          async () => [{ kind: "addon", id: "a", bytes: "unlimited" as const }],
          async () => [{ kind: "addon", id: "b", bytes: 3 }],
        ],
      },
    );

    expect(quota.bytes).toBeNull();
  });
});

describe("a File owner's grace period", () => {
  it("is the tier's storageGraceDays from the Pricing catalog", async () => {
    const quota = await getStorageQuota(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      world({
        subscriptionMode: "user",
        catalog: { free: { storageBytes: 1 * GIB, storageGraceDays: 7 } },
      }),
    );

    expect(quota.graceDays).toBe(7);
  });

  it("is 30 days when the tier sets none, or sets one that is not a whole number of days", async () => {
    for (const storageGraceDays of [undefined, -1, 2.5]) {
      const limits: Record<string, number> = { storageBytes: 1 * GIB };
      if (storageGraceDays !== undefined) {
        limits.storageGraceDays = storageGraceDays;
      }
      const quota = await getStorageQuota(
        { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
        world({ subscriptionMode: "user", catalog: { free: limits } }),
      );

      expect(quota.graceDays).toBe(30);
    }
  });

  it("is validated by the admin plans routes", () => {
    expect(planLimitsSchema.safeParse({ storageGraceDays: 14 }).success).toBe(true);
    expect(planLimitsSchema.safeParse({ storageGraceDays: -3 }).success).toBe(false);
    expect(planLimitsSchema.safeParse({ storageGraceDays: 1.5 }).success).toBe(false);
  });
});

describe("a change in what an entitlement contributes", () => {
  const ORG_1 = { owner: { type: "organization" as const, id: "org_1" }, actorUserId: "user_1" };
  const proOrganization = world({
    subscriptionMode: "organization",
    memberships: { "org:org_1": { tier: "pro", billingCadence: "monthly" } },
  });

  it("gives the quota before and after a tier's catalog row lowers its storage", async () => {
    const quota = await getStorageQuotaChange(
      ORG_1,
      { kind: "tier", id: "pro", source: "plan_pro", bytes: 20 * GIB },
      proOrganization,
    );

    expect(quota.before.bytes).toBe(100 * GIB);
    expect(quota.after.bytes).toBe(20 * GIB);
  });

  it("leaves the quota alone when the change is to another catalog row of the tier", async () => {
    const quota = await getStorageQuotaChange(
      ORG_1,
      { kind: "tier", id: "pro", source: "plan_pro_yearly", bytes: 20 * GIB },
      proOrganization,
    );

    expect(quota.after.bytes).toBe(100 * GIB);
  });

  it("removes a seat's contribution, for one organization only", async () => {
    const seat = async () => [{ kind: "seat", id: "seat_1", bytes: 5 * GIB }];
    const dependencies = { contributors: [...(proOrganization.contributors ?? []), seat] };
    const removal = {
      kind: "seat",
      id: "seat_1",
      bytes: 0,
      owners: [{ type: "organization" as const, id: "org_1" }],
    };

    const organization = await getStorageQuotaChange(ORG_1, removal, dependencies);
    const other = await getStorageQuotaChange(
      { owner: { type: "organization", id: "org_2" }, actorUserId: "user_1" },
      removal,
      dependencies,
    );

    expect(organization.before.bytes).toBe(105 * GIB);
    expect(organization.after.bytes).toBe(100 * GIB);
    expect(other.after.bytes).toBe(other.before.bytes);
  });

  it("makes an unlimited tier limited when its row gets a limit", async () => {
    const quota = await getStorageQuotaChange(
      { owner: { type: "user", id: "user_1" }, actorUserId: "user_1" },
      { kind: "tier", id: "ultimate", source: "plan_ultimate", bytes: 1 * GIB },
      world({
        subscriptionMode: "user",
        memberships: { "user:user_1": { tier: "ultimate", billingCadence: "yearly" } },
      }),
    );

    expect(quota.before.bytes).toBeNull();
    expect(quota.after.bytes).toBe(1 * GIB);
  });
});
