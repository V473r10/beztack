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

/**
 * The change in contributions when a tier's catalog row gets new `limits`,
 * if they lower its storage: a smaller `storageBytes`, a limit on an
 * unlimited row, or no valid `storageBytes` left (0 bytes). `null` when
 * storage stays or goes up, which needs no confirmation (ADR 0010).
 */
export function loweredStorageLimit(
  plan: { id: string; canonicalTierId: string; limits: Record<string, number> | null },
  limits: Record<string, number>,
): ContributionChange | null {
  const before = toContributionBytes(plan.limits?.[STORAGE_BYTES_LIMIT]);
  const after = toContributionBytes(limits[STORAGE_BYTES_LIMIT]);
  if (after === "unlimited" || (before !== "unlimited" && after >= before)) {
    return null;
  }
  return { kind: "tier", id: plan.canonicalTierId, source: plan.id, bytes: after };
}
