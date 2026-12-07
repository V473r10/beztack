import {
  defineEventHandler,
  getQuery,
  getRouterParam,
  sendRedirect,
  sendStream,
  setResponseHeader,
} from "h3";
import { FILE_CACHE_MAX_AGE_SECONDS, files, type SignedLinkQuery } from "@/server/domain/files";
import { rethrowFilesError } from "@/server/utils/files-errors";
import { getOptionalSession } from "@/server/utils/require-auth";

/** Cached at Vercel's edge (and in browsers) for about a minute. */
const PUBLIC_CACHE_CONTROL = `public, max-age=${FILE_CACHE_MAX_AGE_SECONDS}, s-maxage=${FILE_CACHE_MAX_AGE_SECONDS}`;

/** A Private File's answer is for one reader: nobody caches it. */
const PRIVATE_CACHE_CONTROL = "private, no-store";

/** The `expires` and `signature` of a link Beztack signed, when both are there. */
function signedQuery(query: Record<string, unknown>): SignedLinkQuery | undefined {
  const { expires, signature } = query;
  return typeof expires === "string" && typeof signature === "string"
    ? { expires, signature }
    : undefined;
}

/**
 * What a Public File of a File owner whose Files are read-only answers
 * (ADR 0010): a neutral grey picture, so pages degrade instead of breaking.
 */
const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e5e7eb"/></svg>';

/**
 * The stable link of a File. Records never store storage URLs: they store
 * this. A Public File redirects to its storage URL. A Private File redirects
 * a reader its records allow to a link that expires shortly; the session is
 * read only for Private Files. While a File owner's Files are read-only, its
 * Public Files answer a placeholder.
 */
export default defineEventHandler(async (event) => {
  try {
    const link = await files.resolveLink(getRouterParam(event, "id") ?? "", {
      async viewer() {
        const session = await getOptionalSession(event);
        return session
          ? {
              userId: session.user.id,
              activeOrganizationId: session.session.activeOrganizationId ?? null,
            }
          : null;
      },
      signed: signedQuery(getQuery(event)),
    });
    if (link.type === "redirect") {
      setResponseHeader(event, "Cache-Control", PUBLIC_CACHE_CONTROL);
      return sendRedirect(event, link.url, 302);
    }
    if (link.type === "placeholder") {
      setResponseHeader(event, "Cache-Control", PUBLIC_CACHE_CONTROL);
      setResponseHeader(event, "Content-Type", "image/svg+xml");
      setResponseHeader(event, "Content-Security-Policy", "default-src 'none'");
      setResponseHeader(event, "X-Content-Type-Options", "nosniff");
      return PLACEHOLDER_SVG;
    }
    if (link.type === "signed") {
      setResponseHeader(event, "Cache-Control", PRIVATE_CACHE_CONTROL);
      return sendRedirect(event, link.url, 302);
    }
    setResponseHeader(
      event,
      "Cache-Control",
      link.visibility === "public" ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL,
    );
    setResponseHeader(event, "Content-Type", link.contentType);
    setResponseHeader(event, "Content-Length", link.size);
    setResponseHeader(event, "X-Content-Type-Options", "nosniff");
    return sendStream(event, link.body);
  } catch (error) {
    rethrowFilesError(error);
  }
});
