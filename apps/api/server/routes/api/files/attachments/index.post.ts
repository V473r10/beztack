import { defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { requireAuth } from "@/server/utils/membership";

const attachSchema = z.object({
  fileId: z.string().min(1),
  recordType: z.string().min(1),
  recordId: z.string().min(1),
  slot: z.string().min(1),
  replace: z.boolean().optional(),
});

/** Attach a File to a record, with its record type's change check. */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  try {
    const body = attachSchema.parse((await readBody(event)) ?? {});
    const file = await files.attach({
      actor: { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId },
      fileId: body.fileId,
      record: { type: body.recordType, id: body.recordId },
      slot: body.slot,
      replace: body.replace,
    });
    return { file };
  } catch (error) {
    rethrowFilesError(error);
  }
});
