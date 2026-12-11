import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { toFilesActor } from "@/server/utils/files-actor";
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
      actor: toFilesActor(auth),
      uploaderId: getRouterParam(event, "userId") ?? "",
    });
  } catch (error) {
    rethrowFilesError(error);
  }
});
