import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/** Finish an upload: check the Staged upload and record a Pending File. */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const file = await files.completeUpload({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      uploadId: getRouterParam(event, "id") ?? "",
    });
    return { file };
  } catch (error) {
    rethrowFilesError(error);
  }
});
