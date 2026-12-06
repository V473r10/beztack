import { defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const requestUploadSchema = z.object({
  kind: z.string().min(1),
  size: z.number().int(),
  type: z.string(),
});

/** Request an upload link. Nothing is sent to storage before this answers. */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const body = requestUploadSchema.parse((await readBody(event)) ?? {});
    const upload = await files.requestUpload({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      ...body,
    });
    return { ...upload, expiresAt: upload.expiresAt.toISOString() };
  } catch (error) {
    rethrowFilesError(error);
  }
});
