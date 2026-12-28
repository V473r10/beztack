// @beztack/files: the one place Beztack uses files-sdk (docs/adr/0009).
// Beztack uses only its adapters; the upload protocol, the File registry and
// the Files module live in apps/api.
export type { Adapter } from "files-sdk";
export {
  defineFiles,
  FILE_CACHE_MAX_AGE_SECONDS,
  type FileKindDeclaration,
  type FileOwnerType,
  type FilesDeclaration,
  type FileVisibility,
  type LinkSigner,
  type PrivateStorageInstance,
  type PublicStorageInstance,
  type RecordAccess,
  type RecordTypeDeclaration,
  type StorageInstance,
} from "./declaration.js";
export {
  hmacLinkSigner,
  localDiskPrivateStorage,
  localDiskStorage,
  memoryPrivateStorage,
  memoryStorage,
  vercelBlobPrivateStorage,
  vercelBlobPublicStorage,
} from "./storage.js";
