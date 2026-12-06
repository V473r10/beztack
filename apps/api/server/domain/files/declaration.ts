// What a Derived project's `file-kinds.ts` imports. It is the one file of this
// module imported directly instead of through the directory: `index.ts` loads
// the production adapter, which loads `file-kinds.ts`.
import { copy as copyBlob } from "@vercel/blob";
import { fs } from "files-sdk/fs";
import { memory } from "files-sdk/memory";
import { vercelBlob } from "files-sdk/vercel-blob";
import type { StorageInstance } from "./contract";

export {
  defineFiles,
  type FileKindDeclaration,
  type FilesDeclaration,
  type StorageInstance,
} from "./contract";

/** Files are stored with a short CDN cache, so trashing one takes effect fast. */
export const FILE_CACHE_MAX_AGE_SECONDS = 60;

/**
 * Public Files on Vercel Blob. Links write once (`allowOverwrite: false`) and
 * bind size and type. Vercel Blob's copy drops the cache time, so promotion
 * sets it again. Reads `BLOB_READ_WRITE_TOKEN`.
 */
export function vercelBlobPublicStorage(): StorageInstance {
  return {
    adapter: vercelBlob({ access: "public", allowOverwrite: false }),
    directUpload: true,
    serve: "redirect",
    async copy(from, to, { contentType }) {
      await copyBlob(from, to, {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: FILE_CACHE_MAX_AGE_SECONDS,
        contentType,
      });
    },
  };
}

/**
 * Files on the local disk, for development. `fs` signs no links, so uploads
 * relay through Beztack and `/files/<id>` streams the bytes.
 */
export function localDiskStorage(root: string): StorageInstance {
  return { adapter: fs({ root }), directUpload: false, serve: "stream" };
}

/** Files in memory, for tests. */
export function memoryStorage(): StorageInstance {
  return { adapter: memory(), directUpload: true, serve: "redirect" };
}
