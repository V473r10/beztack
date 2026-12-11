import { defineEventHandler, getRouterParam } from "h3";
import { files } from "@/server/domain/files";
import { toFilesActor } from "@/server/utils/files-actor";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

/**
 * Trash every File one Uploader keeps in the Active organization, with the
 * usual permissions per File. Answers how many went and which stayed, and
 * why. Organization admins only.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    return await files.trashUploaderFiles({
      actor: toFilesActor(auth),
      uploaderId: getRouterParam(event, "userId") ?? "",
    });
  } catch (error) {
    rethrowFilesError(error);
  }
});
