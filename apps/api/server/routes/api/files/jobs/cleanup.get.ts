import { defineEventHandler } from "h3";
import { files } from "@/server/domain/files";
import { requireCronSecret } from "@/server/utils/cron-secret";

/**
 * Daily, on Vercel Cron (`nitro.config.ts`): purge Files trashed longer than
 * the retention period, then remove Orphaned Files.
 */
export default defineEventHandler(async (event) => {
  requireCronSecret(event, "FILES_CLEANUP_CRON_SECRET");

  const trash = await files.purgeExpiredTrash();
  const orphans = await files.removeOrphanedFiles();
  return { trash, orphans };
});
