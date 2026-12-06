import { copy as copyBlob } from "@vercel/blob";
import { fs } from "files-sdk/fs";
import { memory } from "files-sdk/memory";
import { vercelBlob } from "files-sdk/vercel-blob";
import { FILE_CACHE_MAX_AGE_SECONDS, type StorageInstance } from "./declaration";

/**
 * Public Files on Vercel Blob. Links write once (`allowOverwrite: false`) and
 * bind size and type. Vercel Blob's copy drops the cache time, so promotion
 * sets it again. Both use `BLOB_READ_WRITE_TOKEN`, so links and promotion
 * always reach the same store.
 */
export function vercelBlobPublicStorage(
  token = process.env.BLOB_READ_WRITE_TOKEN,
): StorageInstance {
  if (!token) {
    throw new Error("Files: BLOB_READ_WRITE_TOKEN is required to store Files on Vercel Blob");
  }
  return {
    adapter: vercelBlob({ access: "public", allowOverwrite: false, token }),
    directUpload: true,
    serve: "redirect",
    async copy(from, to, { contentType }) {
      await copyBlob(from, to, {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: FILE_CACHE_MAX_AGE_SECONDS,
        contentType,
        token,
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
