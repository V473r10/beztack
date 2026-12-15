import { useQuery } from "@tanstack/react-query";
import { requestJson } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

const STALE_TIME_MS = 60_000;

/**
 * Whose Files to measure: the signed-in user's own, or the Active
 * organization's. The API reads the organization from the session, so
 * `organizationId` only keys the cache: switching organizations never serves
 * the previous one's usage.
 */
export type StorageUsageOwner = { type: "user" } | { type: "organization"; organizationId: string };

/** A File owner's bytes in Files against its Storage quota (`null` = unlimited). */
export type StorageUsage = {
  usedBytes: number;
  quotaBytes: number | null;
};

/** What `GET /api/files/storage` answers. */
type StorageUsageResponse = StorageUsage & {
  owner: { type: "user" | "organization"; id: string };
  contributions: unknown[];
};

/**
 * Reads a File owner's storage usage against its Storage quota. The
 * organization's needs a Billing manager; the API answers 403 to anyone else,
 * and the query fails rather than showing a usage it does not know.
 * Pass `null` while the owner is not known yet.
 */
export function useStorageUsage(owner: StorageUsageOwner | null) {
  return useQuery({
    queryKey: queryKeys.files.storage(
      owner?.type ?? "user",
      owner?.type === "organization" ? owner.organizationId : undefined,
    ),
    queryFn: async (): Promise<StorageUsage> => {
      const { usedBytes, quotaBytes } = await requestJson<StorageUsageResponse>(
        `/api/files/storage?owner=${owner?.type ?? "user"}`,
      );
      return { usedBytes, quotaBytes };
    },
    enabled: owner !== null,
    staleTime: STALE_TIME_MS,
  });
}
