import { z } from "zod";
import type { ContributionChange } from "@/server/domain/files";
import {
  isStorageBytesLimit,
  isStorageGraceDaysLimit,
  STORAGE_BYTES_LIMIT,
  STORAGE_GRACE_DAYS_LIMIT,
  toContributionBytes,
} from "./storage-quota";

/**
 * A plan's `limits` as the admin plans routes accept them: numbers, `-1` for
 * unlimited. `storageBytes`, the tier's Storage quota contribution, must be a
 * whole number of bytes or `-1`. `storageGraceDays`, the tier's Storage
 * overage grace period, must be a whole number of days.
 */
export const planLimitsSchema = z
  .record(z.string(), z.number())
  .refine(
    (limits) =>
      !(STORAGE_BYTES_LIMIT in limits) || isStorageBytesLimit(limits[STORAGE_BYTES_LIMIT]),
    {
      message: `${STORAGE_BYTES_LIMIT} must be a whole number of bytes, or -1 for unlimited`,
      path: [STORAGE_BYTES_LIMIT],
    },
  )
  .refine(
    (limits) =>
      !(STORAGE_GRACE_DAYS_LIMIT in limits) ||
      isStorageGraceDaysLimit(limits[STORAGE_GRACE_DAYS_LIMIT]),
    {
      message: `${STORAGE_GRACE_DAYS_LIMIT} must be a whole number of days`,
      path: [STORAGE_GRACE_DAYS_LIMIT],
    },
  );

function lowers(before: number | "unlimited", after: number | "unlimited"): boolean {
  return after !== "unlimited" && (before === "unlimited" || after < before);
}

/**
 * The changes in contributions that lower some File owner's Storage quota
 * when a tier's catalog row is edited, each to be previewed before it is
 * saved (ADR 0010). Empty when storage stays or goes up, which needs no
 * confirmation.
 *
 * - New `limits` lower the row's contribution with a smaller `storageBytes`,
 *   a limit on an unlimited row, or no valid `storageBytes` left (0 bytes).
 * - A new `canonicalTierId` moves the row: its old tier loses what it
 *   contributed (taken as 0 bytes, though another row of that tier may take
 *   over), and every owner of its new tier may get its contribution instead.
 */
export function loweredStorageContributions(
  plan: { id: string; canonicalTierId: string; limits: Record<string, number> | null },
  update: { canonicalTierId?: string; limits?: Record<string, number> },
): ContributionChange[] {
  const before = toContributionBytes(plan.limits?.[STORAGE_BYTES_LIMIT]);
  const after = toContributionBytes((update.limits ?? plan.limits)?.[STORAGE_BYTES_LIMIT]);
  const tier = update.canonicalTierId ?? plan.canonicalTierId;
  if (tier === plan.canonicalTierId) {
    return lowers(before, after) ? [{ kind: "tier", id: tier, source: plan.id, bytes: after }] : [];
  }
  const changes: ContributionChange[] = [];
  if (lowers(before, 0)) {
    changes.push({ kind: "tier", id: plan.canonicalTierId, source: plan.id, bytes: 0 });
  }
  if (after !== "unlimited") {
    changes.push({ kind: "tier", id: tier, bytes: after });
  }
  return changes;
}
