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
 * What a Public File of a File owner whose Files are read-only answers
 * (ADR 0010): a neutral grey picture, so pages degrade instead of breaking.
 */
const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e5e7eb"/></svg>';

/**
 * The stable link of a File. Records never store storage URLs: they store
 * this. A Public File redirects to its storage URL, or answers a placeholder
 * while its File owner's Files are read-only.
 */
export default defineEventHandler(async (event) => {
  try {
    const link = await files.resolveLink(getRouterParam(event, "id") ?? "");
    setResponseHeader(event, "Cache-Control", FILE_LINK_CACHE_CONTROL);
    if (link.type === "redirect") {
      return sendRedirect(event, link.url, 302);
    }
    if (link.type === "placeholder") {
      setResponseHeader(event, "Content-Type", "image/svg+xml");
      setResponseHeader(event, "Content-Security-Policy", "default-src 'none'");
      setResponseHeader(event, "X-Content-Type-Options", "nosniff");
      return PLACEHOLDER_SVG;
    }
    setResponseHeader(event, "Content-Type", link.contentType);
    setResponseHeader(event, "Content-Length", link.size);
    setResponseHeader(event, "X-Content-Type-Options", "nosniff");
    return sendStream(event, link.body);
  } catch (error) {
    rethrowFilesError(error);
  }
});
