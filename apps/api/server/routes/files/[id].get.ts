import {
  defineEventHandler,
  getRouterParam,
  sendRedirect,
  sendStream,
  setResponseHeader,
} from "h3";
import { FILE_CACHE_MAX_AGE_SECONDS, files } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";

/** Cached at Vercel's edge (and in browsers) for about a minute. */
const FILE_LINK_CACHE_CONTROL = `public, max-age=${FILE_CACHE_MAX_AGE_SECONDS}, s-maxage=${FILE_CACHE_MAX_AGE_SECONDS}`;

/**
 * The stable link of a File. Records never store storage URLs: they store
 * this. A Public File redirects to its storage URL.
 */
export default defineEventHandler(async (event) => {
  try {
    const link = await files.resolveLink(getRouterParam(event, "id") ?? "");
    setResponseHeader(event, "Cache-Control", FILE_LINK_CACHE_CONTROL);
    if (link.type === "redirect") {
      return sendRedirect(event, link.url, 302);
    }
    setResponseHeader(event, "Content-Type", link.contentType);
    setResponseHeader(event, "Content-Length", link.size);
    setResponseHeader(event, "X-Content-Type-Options", "nosniff");
    return sendStream(event, link.body);
  } catch (error) {
    rethrowFilesError(error);
  }
});
