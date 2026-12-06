import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/**
 * Move a File to the trash: through its records' change checks when it is
 * attached; by its Uploader or an Organization admin while it is pending.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const file = await files.trash({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      fileId: getRouterParam(event, "id") ?? "",
    });
    return { file };
  } catch (error) {
    rethrowFilesError(error);
  }
});
