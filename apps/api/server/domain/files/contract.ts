import type { Adapter } from "files-sdk";

/**
 * Files: uploads, the File registry and the stable `/files/<id>` link.
 *
 * Decisions recorded here (ADR 0008, ADR 0009, GLOSSARY.md "Files"):
 * - The File kind fixes the File owner: an organization-owned kind uploads
 *   into the caller's Active organization, a user-owned kind into the caller.
 *   The owner is fixed when the link is signed, so switching the Active
 *   organization during an upload changes nothing.
 * - Signing a link is one transaction: it checks the declared size and type
 *   against the File kind and the Pending File cap, then reserves the upload.
 *   Uploads still in flight count against the cap, so parallel requests cannot
 *   all pass it.
 * - The browser only ever writes to `staging/<uploadId>`. Completing an upload
 *   checks the Staged upload and copies it to a key under the File owner's
 *   prefix that no browser was given, then deletes the staging object.
 * - Each upload id completes once.
 */

/**
 * About a minute: how long Files are cached in storage's CDN and how long
 * `/files/<id>` is cached at the edge, so trashing a File or restricting its
 * owner takes effect within that minute.
 */
export const FILE_CACHE_MAX_AGE_SECONDS = 60;

export type FileOwnerType = "organization" | "user";

export type FileOwner = { type: FileOwnerType; id: string };

export type FileVisibility = "public" | "private";

export type FileState = "pending" | "attached" | "trashed" | "purged";

/** A declared purpose for uploads (GLOSSARY.md "File kind"). */
export type FileKindDeclaration = {
  /** Plural, user-visible name used in refusals, e.g. "Product photos". */
  label: string;
  owner: FileOwnerType;
  /** A File never changes visibility. Private unless declared public. */
  visibility: FileVisibility;
  /** Name of the storage instance in `storage` that holds this kind's Files. */
  storage: string;
  /** Largest accepted File, in bytes. */
  maxSize: number;
  /** Accepted MIME types, exact. SVG is refused in every default kind. */
  types: readonly string[];
  /** Most Pending Files one owner may hold of this kind. Default 50. */
  pendingCap?: number;
};

/**
 * One storage backend, built from a files-sdk adapter. Its name is the
 * Storage location recorded with each File.
 */
export type StorageInstance = {
  adapter: Adapter;
  /**
   * `true` when the adapter signs upload links the browser writes to
   * directly (Vercel Blob, S3…). `false` relays the bytes through Beztack's
   * own staging route, for backends with no signer (`fs` in development).
   */
  directUpload: boolean;
  /**
   * How `/files/<id>` answers for a Public File: `redirect` to the adapter's
   * URL, or `stream` the bytes (for `fs`, whose files have no URL).
   */
  serve: "redirect" | "stream";
  /**
   * Promotion copy, for an adapter whose own `copy` cannot set the short
   * cache time Files are stored with. Defaults to `adapter.copy`.
   */
  copy?: (from: string, to: string, options: { contentType: string }) => Promise<void>;
};

/** What a Derived project declares in its Custom-owned `file-kinds.ts`. */
export type FilesDeclaration = {
  storage: Record<string, () => StorageInstance>;
  kinds: Record<string, FileKindDeclaration>;
};

export function defineFiles<T extends FilesDeclaration>(declaration: T): T {
  return declaration;
}

/** The signed-in caller. */
export type FilesActor = {
  userId: string;
  activeOrganizationId?: string | null;
};

/** Where the browser sends the bytes. Only ever `staging/<uploadId>`. */
export type UploadLink =
  | { method: "PUT"; url: string; headers?: Record<string, string> }
  | { method: "POST"; url: string; fields: Record<string, string> };

export type RequestedUpload = {
  uploadId: string;
  expiresAt: Date;
  link: UploadLink;
};

/** A File as callers see it. Never its storage key. */
export type FileSummary = {
  id: string;
  kind: string;
  owner: FileOwner;
  uploaderId: string;
  size: number;
  type: string;
  state: FileState;
  /** The stable link, `/files/<id>`. */
  path: string;
};

export type FileLink =
  | { type: "redirect"; url: string }
  | { type: "stream"; body: ReadableStream<Uint8Array>; contentType: string; size: number };

export type FilesErrorCode =
  | "organization_required"
  | "not_a_member"
  | "unknown_file_kind"
  | "invalid_size"
  | "file_too_large"
  | "type_not_allowed"
  | "pending_file_cap_reached"
  | "upload_not_found"
  | "upload_expired"
  | "upload_already_completed"
  | "upload_already_sent"
  | "upload_not_relayed"
  | "staged_upload_missing"
  | "staged_upload_mismatch"
  | "file_not_found";

const STATUS_BY_CODE: Record<FilesErrorCode, number> = {
  organization_required: 409,
  not_a_member: 403,
  unknown_file_kind: 400,
  invalid_size: 400,
  file_too_large: 413,
  type_not_allowed: 415,
  pending_file_cap_reached: 409,
  upload_not_found: 404,
  upload_expired: 410,
  upload_already_completed: 409,
  upload_already_sent: 409,
  upload_not_relayed: 404,
  staged_upload_missing: 409,
  staged_upload_mismatch: 422,
  file_not_found: 404,
};

/** A refusal. `message` is user-visible and names the limit it enforces. */
export class FilesError extends Error {
  readonly code: FilesErrorCode;
  readonly statusCode: number;

  constructor(code: FilesErrorCode, message: string) {
    super(message);
    this.name = "FilesError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
  }
}

export interface Files {
  /**
   * Resolve the File owner, check the declared size and type and the
   * Pending File cap, reserve the upload and sign a link to its staging key.
   */
  requestUpload(input: {
    actor: FilesActor;
    kind: string;
    size: number;
    type: string;
  }): Promise<RequestedUpload>;

  /**
   * Write relayed bytes to an upload's staging key, for storage instances
   * with `directUpload: false`. The upload id is the capability, like a
   * signed link: it must be in flight, unexpired, and the bytes must match
   * what was declared. A staging key is written once. Every check runs
   * before `readBody` is called.
   */
  writeStagedUpload(input: {
    uploadId: string;
    /** The declared length (`Content-Length`): checked before any byte is read. */
    size: number;
    type: string;
    readBody: () => Promise<Uint8Array>;
  }): Promise<void>;

  /**
   * Check the Staged upload, promote it under the File owner's prefix and
   * record a Pending File. Only the Uploader completes, once.
   */
  completeUpload(input: { actor: FilesActor; uploadId: string }): Promise<FileSummary>;

  /** Where `/files/<id>` sends a reader. Public Files only, for now. */
  resolveLink(fileId: string): Promise<FileLink>;
}
