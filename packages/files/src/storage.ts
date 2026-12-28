import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { copy as copyBlob } from "@vercel/blob";
import { fs } from "files-sdk/fs";
import { memory } from "files-sdk/memory";
import { vercelBlob } from "files-sdk/vercel-blob";
import {
  FILE_CACHE_MAX_AGE_SECONDS,
  type LinkSigner,
  type PrivateStorageInstance,
  type PublicStorageInstance,
} from "./declaration.js";

/**
 * Public Files on Vercel Blob. Links write once (`allowOverwrite: false`) and
 * bind size and type. Vercel Blob's copy drops the cache time, so promotion
 * sets it again. Both use `BLOB_READ_WRITE_TOKEN`, so links and promotion
 * always reach the same store.
 */
export function vercelBlobPublicStorage(
  token = process.env.BLOB_READ_WRITE_TOKEN,
): PublicStorageInstance {
  if (!token) {
    throw new Error("Files: BLOB_READ_WRITE_TOKEN is required to store Files on Vercel Blob");
  }
  return {
    visibility: "public",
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
 * Private Files on Vercel Blob, in a store of their own: a Vercel Blob store
 * is public or private for good. Readers get Vercel Blob's presigned links,
 * which expire. Uses `BLOB_PRIVATE_READ_WRITE_TOKEN`, the private store's.
 */
export function vercelBlobPrivateStorage(
  token = process.env.BLOB_PRIVATE_READ_WRITE_TOKEN,
): PrivateStorageInstance {
  if (!token) {
    throw new Error(
      "Files: BLOB_PRIVATE_READ_WRITE_TOKEN is required to store Private Files on Vercel Blob",
    );
  }
  return {
    visibility: "private",
    adapter: vercelBlob({ access: "private", allowOverwrite: false, token }),
    directUpload: true,
    signing: "adapter",
    async copy(from, to, { contentType }) {
      await copyBlob(from, to, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType,
        token,
      });
    },
  };
}

/**
 * Signs links with HMAC-SHA256. The secret defaults to a random one, so its
 * links work only in the process that signed them: enough for development
 * and tests, which is all a backend without its own signer is used for.
 */
export function hmacLinkSigner(secret: Uint8Array = randomBytes(32)): LinkSigner {
  const sign = (key: string, expiresAt: number) =>
    createHmac("sha256", secret).update(`${expiresAt}\n${key}`).digest("base64url");
  return {
    sign,
    verify(key, expiresAt, signature) {
      const expected = Buffer.from(sign(key, expiresAt));
      const given = Buffer.from(signature);
      return expected.length === given.length && timingSafeEqual(expected, given);
    },
  };
}

/**
 * Files on the local disk, for development. `fs` signs no links, so uploads
 * relay through Beztack and `/files/<id>` streams the bytes.
 */
export function localDiskStorage(root: string): PublicStorageInstance {
  return { visibility: "public", adapter: fs({ root }), directUpload: false, serve: "stream" };
}

/**
 * Private Files on the local disk, for development. Use a root of their own,
 * apart from public Files. Beztack signs the links readers get and streams
 * the bytes.
 */
export function localDiskPrivateStorage(
  root: string,
  signer: LinkSigner = hmacLinkSigner(),
): PrivateStorageInstance {
  return { visibility: "private", adapter: fs({ root }), directUpload: false, signing: signer };
}

/** Files in memory, for tests. */
export function memoryStorage(): PublicStorageInstance {
  return { visibility: "public", adapter: memory(), directUpload: true, serve: "redirect" };
}

/** Private Files in memory, for tests. Beztack signs the links readers get. */
export function memoryPrivateStorage(
  signer: LinkSigner = hmacLinkSigner(),
): PrivateStorageInstance {
  return { visibility: "private", adapter: memory(), directUpload: true, signing: signer };
}
