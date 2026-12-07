import { defineEventHandler, getQuery } from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/**
 * The Active organization's Files by Uploader, with each one's File count and
 * total size, members who left included. `?former=true` lists only former
 * members. Organization admins only.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const uploaders = await files.uploaders({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      formerMembers: getQuery(event).former === "true",
    });
    return { uploaders };
  } catch (error) {
    rethrowFilesError(error);
  }
});
