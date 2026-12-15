import { defineEventHandler } from "h3";
import { files } from "@/server/domain/files";
import { requireCronSecret } from "@/server/utils/cron-secret";

/**
 * Daily, on Vercel Cron (`nitro.config.ts`): recalculate every File owner
 * storing Files and move every Storage overage through its timeline (ADR
 * 0010). Starts the overages of owners whose Membership lapsed with no
 * billing event, ends the ones back under their quota, sends the notices
 * that are due, and at day 180 trashes the newest Files.
 */
export default defineEventHandler(async (event) => {
  requireCronSecret(event, "FILES_OVERAGES_CRON_SECRET");

  return await files.stepOverages();
});
