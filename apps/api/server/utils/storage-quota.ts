/**
 * A File owner's Storage quota, from the Pricing catalog (ADR 0008, ADR 0010).
 *
 * The quota is the sum of what each of the File owner's entitlements
 * contributes. Each kind of entitlement is a `StorageContributor`: today only
 * the tier of its Membership (an Admin tier override replaces it), later seats
 * and storage add-ons. Adding one is a new contributor in the default list;
 * callers of `getStorageQuota` do not change.
 *
 * Rules enforced here:
 * - User-owned Files count against the user's own Membership, the free tier
 *   included; organization-owned Files against the organization's. A File
 *   owner with no Membership of its own in this subscription mode (a user
 *   when organizations subscribe, an organization when users do) gets the
 *   free tier.
 * - A tier contributes its Pricing catalog `limits.storageBytes`. `-1` is
 *   unlimited. A missing or invalid value contributes 0 bytes: an unreadable
 *   catalog row never grants storage.
 * - Any unlimited contribution makes the quota unlimited (`bytes: null`).
 * - A tier's `limits.storageGraceDays` sets the grace period of a Storage
 *   overage (ADR 0010); 30 days when it sets none or an invalid value. With
 *   several contributions setting one, the shortest applies.
 */
// Type-only imports: erased at runtime, so tests never load the production adapters.
import type { ContributionChange, FileOwner } from "@/server/domain/files";
import type { MembershipBillingCadence, MembershipInfo } from "./membership";

/** The Pricing catalog's `limits` key for a tier's storage, in bytes. */
export const STORAGE_BYTES_LIMIT = "storageBytes";

/** The Pricing catalog's `limits` key for a tier's Storage overage grace period, in days. */
export const STORAGE_GRACE_DAYS_LIMIT = "storageGraceDays";

/** The grace period when the Pricing catalog sets none. */
export const DEFAULT_STORAGE_GRACE_DAYS = 30;

const UNLIMITED = -1;
const FREE_TIER = "free";

/** What one entitlement adds to a Storage quota, such as `{ kind: "tier", id: "pro" }`. */
export type StorageContribution = {
  kind: string;
  id: string;
  /** What sets it, such as the Pricing catalog row a tier's limits come from. */
  source?: string;
  /** Bytes, or `"unlimited"`. */
  bytes: number | "unlimited";
  /** The grace period this entitlement sets, in days, when it sets one. */
  graceDays?: number;
};

export type StorageQuotaRequest = {
  owner: FileOwner;
  /**
   * The signed-in user asking. Resolving an organization's Membership may
   * fall back to the Payment provider, which is searched by this user's email.
   */
  actorUserId: string;
};

export type StorageQuota = {
  owner: FileOwner;
  /** The most bytes the File owner may keep, or `null` when unlimited. */
  bytes: number | null;
  contributions: StorageContribution[];
  /** The grace period of a Storage overage, in days. */
  graceDays: number;
};

/** One kind of entitlement: what it contributes to a File owner's quota. */
export type StorageContributor = (request: StorageQuotaRequest) => Promise<StorageContribution[]>;

export type StorageQuotaDependencies = {
  /** Every kind of contribution. Defaults to the production list. */
  contributors?: StorageContributor[];
};

type BillingCadence = MembershipBillingCadence | null;
type TierMembership = Pick<MembershipInfo, "tier" | "billingCadence">;

export type TierContributorDependencies = {
  subscriptionMode: "user" | "organization";
  /** The Membership of a user, or of an organization when `organizationId` is set. */
  membershipOf(input: { userId: string; organizationId?: string }): Promise<TierMembership>;
  /** The Pricing catalog row whose limits apply to a tier, or `null` when it has no such tier. */
  tierPlanOf(
    tier: string,
    billingCadence: BillingCadence,
  ): Promise<{ id: string; limits: Record<string, number> | null } | null>;
};

/** A valid `limits.storageBytes`: a whole number of bytes, or `-1` for unlimited. */
export function isStorageBytesLimit(value: unknown): value is number {
  return (
    value === UNLIMITED || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
  );
}

/** A valid `limits.storageGraceDays`: a whole number of days, zero or more. */
export function isStorageGraceDaysLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** What a `limits.storageBytes` contributes: a missing or invalid value, 0 bytes. */
export function toContributionBytes(value: unknown): number | "unlimited" {
  if (!isStorageBytesLimit(value)) {
    return 0;
  }
  return value === UNLIMITED ? "unlimited" : value;
}

/** The tier of the File owner's Membership, or of its Admin tier override. */
export function tierContributor(dependencies: TierContributorDependencies): StorageContributor {
  return async ({ owner, actorUserId }) => {
    let membership: TierMembership = {
      tier: FREE_TIER,
      billingCadence: null,
    };

    if (owner.type === "user" && dependencies.subscriptionMode === "user") {
      membership = await dependencies.membershipOf({ userId: owner.id });
    } else if (owner.type === "organization" && dependencies.subscriptionMode === "organization") {
      membership = await dependencies.membershipOf({
        userId: actorUserId,
        organizationId: owner.id,
      });
    }

    const plan = await dependencies.tierPlanOf(membership.tier, membership.billingCadence);
    const limits = plan?.limits;
    const graceDays = limits?.[STORAGE_GRACE_DAYS_LIMIT];
    return [
      {
        kind: "tier",
        id: membership.tier,
        ...(plan ? { source: plan.id } : {}),
        bytes: toContributionBytes(limits?.[STORAGE_BYTES_LIMIT]),
        ...(isStorageGraceDaysLimit(graceDays) ? { graceDays } : {}),
      },
    ];
  };
}

const INTERVAL_BY_CADENCE = { monthly: "month", yearly: "year" } as const;

type CatalogRow = {
  id: string;
  interval: string | null;
  status: string | null;
  limits: Record<string, number> | null;
};

/**
 * The catalog row whose limits apply to a tier, among this provider's rows
 * for it: the Membership's Billing cadence first (the monthly row when it has
 * none), then an active row over an archived one.
 */
function pickTierRow(rows: CatalogRow[], billingCadence: BillingCadence): CatalogRow | null {
  const interval = billingCadence ? INTERVAL_BY_CADENCE[billingCadence] : "month";
  const rank = (row: CatalogRow) => [row.interval === interval, row.status === "active"];
  return (
    rows.toSorted((left, right) => {
      const [leftCadence, leftActive] = rank(left);
      const [rightCadence, rightActive] = rank(right);
      return Number(rightCadence) - Number(leftCadence) || Number(rightActive) - Number(leftActive);
    })[0] ?? null
  );
}

/** Membership from `getMembershipInfo`, limits from this provider's catalog rows. */
async function productionContributors(): Promise<StorageContributor[]> {
  const [{ db, plan: planTable }, { and, eq }, { env }, { getMembershipInfo }] = await Promise.all([
    import("@beztack/db"),
    import("drizzle-orm"),
    import("@/env"),
    import("./membership"),
  ]);

  return [
    tierContributor({
      subscriptionMode: env.SUBSCRIPTION_MODE === "organization" ? "organization" : "user",
      async membershipOf({ userId, organizationId }) {
        const { tier, billingCadence } = await getMembershipInfo(userId, organizationId);
        return { tier, billingCadence };
      },
      async tierPlanOf(tier, billingCadence) {
        const rows = await db
          .select({
            id: planTable.id,
            interval: planTable.interval,
            status: planTable.status,
            limits: planTable.limits,
          })
          .from(planTable)
          .where(
            and(eq(planTable.provider, env.PAYMENT_PROVIDER), eq(planTable.canonicalTierId, tier)),
          );
        const row = pickTierRow(rows, billingCadence);
        return row ? { id: row.id, limits: row.limits } : null;
      },
    }),
  ];
}

function sumContributions(owner: FileOwner, contributions: StorageContribution[]): StorageQuota {
  let bytes: number | null = 0;
  for (const contribution of contributions) {
    if (contribution.bytes === "unlimited") {
      bytes = null;
      break;
    }
    bytes += contribution.bytes;
  }

  const graceDays = contributions.flatMap((contribution) =>
    contribution.graceDays === undefined ? [] : [contribution.graceDays],
  );
  return {
    owner,
    bytes,
    contributions,
    graceDays: graceDays.length > 0 ? Math.min(...graceDays) : DEFAULT_STORAGE_GRACE_DAYS,
  };
}

async function contributionsOf(
  request: StorageQuotaRequest,
  dependencies: StorageQuotaDependencies,
): Promise<StorageContribution[]> {
  const contributors = dependencies.contributors ?? (await productionContributors());
  return (await Promise.all(contributors.map((contributor) => contributor(request)))).flat();
}

/** The File owner's Storage quota: the sum of what each of its entitlements contributes. */
export async function getStorageQuota(
  request: StorageQuotaRequest,
  dependencies: StorageQuotaDependencies = {},
): Promise<StorageQuota> {
  return sumContributions(request.owner, await contributionsOf(request, dependencies));
}

function changes(change: ContributionChange, owner: FileOwner, contribution: StorageContribution) {
  return (
    (change.owners?.some((one) => one.type === owner.type && one.id === owner.id) ?? true) &&
    contribution.kind === change.kind &&
    contribution.id === change.id &&
    (change.source === undefined || contribution.source === change.source)
  );
}

/**
 * The File owner's Storage quota before and after a change in what one
 * entitlement contributes, such as a lower storage contribution on a tier's catalog
 * row or a seat removed, read once.
 */
export async function getStorageQuotaChange(
  request: StorageQuotaRequest,
  change: ContributionChange,
  dependencies: StorageQuotaDependencies = {},
): Promise<{ before: StorageQuota; after: StorageQuota }> {
  const contributions = await contributionsOf(request, dependencies);
  return {
    before: sumContributions(request.owner, contributions),
    after: sumContributions(
      request.owner,
      contributions.map((contribution) =>
        changes(change, request.owner, contribution)
          ? { ...contribution, bytes: change.bytes }
          : contribution,
      ),
    ),
  };
}
