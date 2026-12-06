import {
  createError,
  defineEventHandler,
  getRequestHeader,
  getRouterParam,
  readRawBody,
  setResponseStatus,
} from "h3";
import { files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";

/**
 * The upload link for storage that signs none (`fs` in development). Like a
 * signed link, the upload id is the capability: no session is needed, and
 * the Files module refuses anything but the declared bytes, once, before the
 * link expires. Backends that sign links answer 404 here.
 */
export default defineEventHandler(async (event) => {
  const length = Number(getRequestHeader(event, "content-length"));
  if (!(Number.isSafeInteger(length) && length > 0)) {
    throw createError({ statusCode: 411, statusMessage: "The upload needs a Content-Length." });
  }

  try {
    await files.writeStagedUpload({
      uploadId: getRouterParam(event, "id") ?? "",
      size: length,
      type: getRequestHeader(event, "content-type") ?? "",
      // Read only once the upload accepts these bytes.
      readBody: async () => new Uint8Array((await readRawBody(event, false)) ?? Buffer.alloc(0)),
    });
    setResponseStatus(event, 204);
    return null;
  } catch (error) {
    rethrowFilesError(error);
  }
});
