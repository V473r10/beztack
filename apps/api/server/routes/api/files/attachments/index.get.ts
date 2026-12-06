import { defineEventHandler, getQuery } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const listSchema = z.object({
  recordType: z.string().min(1),
  recordId: z.string().min(1),
});

/** A record's Attachments, with its record type's read check. */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const query = listSchema.parse(getQuery(event));
    const attachments = await files.attachments({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      record: { type: query.recordType, id: query.recordId },
    });
    return { attachments };
  } catch (error) {
    rethrowFilesError(error);
  }
});
