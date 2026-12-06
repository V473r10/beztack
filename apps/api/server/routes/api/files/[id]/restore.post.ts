import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/**
 * Take a File out of the trash with the Attachments it had. An Organization
 * admin restores an organization's Files; a user restores their own.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const file = await files.restore({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      fileId: getRouterParam(event, "id") ?? "",
    });
    return { file };
  } catch (error) {
    rethrowFilesError(error);
  }
});
