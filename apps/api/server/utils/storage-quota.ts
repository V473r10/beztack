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
 */
import type { FileOwner } from "@/server/domain/files/contract";

/** The Pricing catalog's `limits` key for a tier's storage, in bytes. */
export const STORAGE_BYTES_LIMIT = "storageBytes";

const UNLIMITED = -1;
const FREE_TIER = "free";

/** What one entitlement adds to a Storage quota, such as `{ kind: "tier", id: "pro" }`. */
export type StorageContribution = {
  kind: string;
  id: string;
  /** Bytes, or `"unlimited"`. */
  bytes: number | "unlimited";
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
};

/** One kind of entitlement: what it contributes to a File owner's quota. */
export type StorageContributor = (request: StorageQuotaRequest) => Promise<StorageContribution[]>;

export type StorageQuotaDependencies = {
  /** Every kind of contribution. Defaults to the production list. */
  contributors?: StorageContributor[];
};

type BillingCadence = "monthly" | "yearly" | null;

export type TierContributorDependencies = {
  subscriptionMode: "user" | "organization";
  /** The Membership of a user, or of an organization when `organizationId` is set. */
  membershipOf(input: {
    userId: string;
    organizationId?: string;
  }): Promise<{ tier: string; billingCadence: BillingCadence }>;
  /** The Pricing catalog's limits for a tier, or `null` when it has no such tier. */
  tierLimitsOf(
    tier: string,
    billingCadence: BillingCadence,
  ): Promise<Record<string, number> | null>;
};

/** A valid `limits.storageBytes`: a whole number of bytes, or `-1` for unlimited. */
export function isStorageBytesLimit(value: unknown): value is number {
  return (
    value === UNLIMITED || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
  );
}

function toContributionBytes(value: unknown): number | "unlimited" {
  if (!isStorageBytesLimit(value)) {
    return 0;
  }
  return value === UNLIMITED ? "unlimited" : value;
}

/** The tier of the File owner's Membership, or of its Admin tier override. */
export function tierContributor(dependencies: TierContributorDependencies): StorageContributor {
  return async ({ owner, actorUserId }) => {
    let membership: { tier: string; billingCadence: BillingCadence } = {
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

    const limits = await dependencies.tierLimitsOf(membership.tier, membership.billingCadence);
    return [
      {
        kind: "tier",
        id: membership.tier,
        bytes: toContributionBytes(limits?.[STORAGE_BYTES_LIMIT]),
      },
    ];
  };
}

async function productionContributors(): Promise<StorageContributor[]> {
  const { productionTierContributorDependencies } = await import("./storage-quota-production");
  return [tierContributor(await productionTierContributorDependencies())];
}

/** The File owner's Storage quota: the sum of what each of its entitlements contributes. */
export async function getStorageQuota(
  request: StorageQuotaRequest,
  dependencies: StorageQuotaDependencies = {},
): Promise<StorageQuota> {
  const contributors = dependencies.contributors ?? (await productionContributors());
  const contributions = (
    await Promise.all(contributors.map((contributor) => contributor(request)))
  ).flat();

  let bytes: number | null = 0;
  for (const contribution of contributions) {
    if (contribution.bytes === "unlimited") {
      bytes = null;
      break;
    }
    bytes += contribution.bytes;
  }

  return { owner: request.owner, bytes, contributions };
}
