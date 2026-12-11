import { defineEventHandler } from "h3";
import { files } from "@/server/domain/files";
import { requireCronSecret } from "@/server/utils/cron-secret";

/**
 * Weekly, on Vercel Cron (`nitro.config.ts`): reconcile storage with the File
 * registry. Unknown objects are deleted; Files missing their bytes are
 * reported to the operator and left as they are.
 */
export default defineEventHandler(async (event) => {
  requireCronSecret(event, "FILES_RECONCILE_CRON_SECRET");

  return await files.reconcile();
});
