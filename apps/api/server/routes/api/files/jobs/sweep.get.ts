import { defineEventHandler } from "h3";
import { files } from "@/server/domain/files";
import { requireCronSecret } from "@/server/utils/cron-secret";

/**
 * Hourly, on Vercel Cron (`nitro.config.ts`): the staging sweep removes
 * abandoned uploads and releases their reservations, then the storage alarm
 * checks the total bytes stored against `FILES_STORAGE_ALARM_BYTES`.
 */
export default defineEventHandler(async (event) => {
  requireCronSecret(event, "FILES_SWEEP_CRON_SECRET");

  const sweep = await files.sweepStaging();
  const storageAlarm = await files.checkStorageAlarm();
  return { sweep, storageAlarm };
});
