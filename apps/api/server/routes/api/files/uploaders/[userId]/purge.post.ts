import { defineEventHandler, getRouterParam, readBody } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const purgeSchema = z.object({ confirm: z.boolean().optional() });

/**
 * Purge every Trashed File one Uploader keeps in the Active organization.
 * Needs `{ "confirm": true }`: without it Files refuses with
 * `purge_confirmation_required`. Organization admins only.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const body = purgeSchema.parse((await readBody(event)) ?? {});
    return await files.purgeUploaderFiles({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      uploaderId: getRouterParam(event, "userId") ?? "",
      confirm: body.confirm === true,
    });
  } catch (error) {
    rethrowFilesError(error);
  }
});
