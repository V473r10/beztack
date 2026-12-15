import { createError } from "h3";
import { z } from "zod";
import { FilesError } from "@/server/domain/files";

/**
 * Answer a Files refusal with its status, its user-visible message and its
 * code in `data.code`, like billing's `organization_required`, so the UI can
 * reuse its "create organization" flow. Other errors pass through.
 */
export function rethrowFilesError(error: unknown): never {
  if (error instanceof FilesError) {
    throw createError({
      statusCode: error.statusCode,
      statusMessage: error.message,
      data: { code: error.code },
    });
  }
  if (error instanceof z.ZodError) {
    throw createError({ statusCode: 400, statusMessage: "Invalid request" });
  }
  throw error;
}
