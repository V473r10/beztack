import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/**
 * The Files one Uploader keeps in the Active organization, newest first, with
 * their count and total size. Organization admins only.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    return await files.uploaderFiles({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      uploaderId: getRouterParam(event, "userId") ?? "",
    });
  } catch (error) {
    rethrowFilesError(error);
  }
});
