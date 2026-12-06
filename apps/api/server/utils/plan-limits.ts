import { z } from "zod";
import { isStorageBytesLimit, STORAGE_BYTES_LIMIT } from "./storage-quota";

/**
 * A plan's `limits` as the admin plans routes accept them: numbers, `-1` for
 * unlimited. `storageBytes`, the tier's Storage quota contribution, must be a
 * whole number of bytes or `-1`.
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
  );
