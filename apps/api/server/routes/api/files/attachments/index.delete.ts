import { defineEventHandler, getQuery } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const detachSchema = z.object({
  fileId: z.string().min(1),
  recordType: z.string().min(1),
  recordId: z.string().min(1),
  slot: z.string().min(1),
});

/**
 * Remove one Attachment, with its record type's change check. Removing a
 * File's last Attachment trashes the File.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const query = detachSchema.parse(getQuery(event));
    const file = await files.detach({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      fileId: query.fileId,
      record: { type: query.recordType, id: query.recordId },
      slot: query.slot,
    });
    return { file };
  } catch (error) {
    rethrowFilesError(error);
  }
});
