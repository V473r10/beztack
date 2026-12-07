import { defineEventHandler, getRouterParam, readBody } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { toFilesActor } from "@/server/utils/files-actor";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const purgeSchema = z.object({ confirm: z.boolean().optional() });

/**
 * Purge a Trashed File: its bytes and its registry row, for good. Needs
 * `{ "confirm": true }`: without it Files refuses with
 * `purge_confirmation_required`.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const body = purgeSchema.parse((await readBody(event)) ?? {});
    await files.purge({
      actor: toFilesActor(auth),
      fileId: getRouterParam(event, "id") ?? "",
      confirm: body.confirm === true,
    });
    return { purged: true };
  } catch (error) {
    rethrowFilesError(error);
  }
});
