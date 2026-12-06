/**
 * Files: uploads, the File registry and the stable `/files/<id>` link.
 *
 * Decisions recorded here (ADR 0008, ADR 0009, GLOSSARY.md "Files"):
 * - The File kind fixes the File owner: an organization-owned kind uploads
 *   into the caller's Active organization, a user-owned kind into the caller.
 *   The owner is fixed when the link is signed, so switching the Active
 *   organization during an upload changes nothing.
 * - Signing a link is one transaction, serialized per File owner: it checks
 *   the Pending File cap, the File-count cap, the Storage quota and any
 *   Storage allowance, then reserves the declared size. Uploads still in
 *   flight count against all four until their completion window closes, so
 *   parallel requests cannot together pass them. Trashed Files count until
 *   they are purged. A Storage allowance refuses only its member's uploads.
 * - The quota is read on every request, so an upgrade raises the room at once.
 * - Completion refuses a Staged upload whose size differs from the reserved
 *   one, so the bytes stored never exceed what the quota check allowed.
 * - The browser only ever writes to `staging/<uploadId>`. Completing an upload
 *   checks the Staged upload and promotes it to a key under the File owner's
 *   prefix that no browser was given, then deletes the staging object.
 * - Kinds that inspect (image and document kinds always do) promote by
 *   streaming the bytes through Beztack once: their real type, detected from
 *   the first bytes, must be the declared one, images are re-encoded without
 *   metadata and SVG is sanitized. The bytes checked are the bytes stored,
 *   and the File records their real size, type and hash. Other kinds promote
 *   by a copy inside storage.
 * - Each upload id completes once.
 */

import type { FileOwnerType } from "@beztack/files";

// The declaration vocabulary (File kinds, storage instances) lives in
// @beztack/files, the one place Beztack uses files-sdk. Callers keep
// importing it from this module.
export {
  defineFiles,
  FILE_CACHE_MAX_AGE_SECONDS,
  type FileKindDeclaration,
  type FileOwnerType,
  type FilesDeclaration,
  type FileVisibility,
  type StorageInstance,
} from "@beztack/files";

export type FileOwner = { type: FileOwnerType; id: string };

export type FileState = "pending" | "attached" | "trashed" | "purged";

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
  /** The stored bytes' size, in bytes. */
  size: number;
  /** For an inspected File, detected from its bytes. */
  type: string;
  /** SHA-256 of the stored bytes, hex. `null` for kinds that do not inspect. */
  hash: string | null;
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
  | "storage_quota_reached"
  | "file_count_cap_reached"
  | "storage_allowance_reached"
  | "upload_not_found"
  | "upload_expired"
  | "upload_already_completed"
  | "upload_already_sent"
  | "upload_not_relayed"
  | "staged_upload_missing"
  | "staged_upload_mismatch"
  | "content_mismatch"
  | "file_not_found";

const STATUS_BY_CODE: Record<FilesErrorCode, number> = {
  organization_required: 409,
  not_a_member: 403,
  unknown_file_kind: 400,
  invalid_size: 400,
  file_too_large: 413,
  type_not_allowed: 415,
  pending_file_cap_reached: 409,
  storage_quota_reached: 409,
  file_count_cap_reached: 409,
  storage_allowance_reached: 409,
  upload_not_found: 404,
  upload_expired: 410,
  upload_already_completed: 409,
  upload_already_sent: 409,
  upload_not_relayed: 404,
  staged_upload_missing: 409,
  staged_upload_mismatch: 422,
  content_mismatch: 415,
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
   * Resolve the File owner, check the declared size and type, the Pending
   * File and File-count caps, the Storage quota and any Storage allowance,
   * reserve the upload and sign a link to its staging key.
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

  /**
   * The bytes a File owner keeps, as its Storage quota counts them: every
   * File not yet purged, Trashed Files included (ADR 0008). Uploads not yet
   * completed are not Files and do not count.
   */
  storageUsed(owner: FileOwner): Promise<number>;

  /**
   * The hourly staging sweep: delete every Staged upload whose upload can no
   * longer complete (its link and completion grace have passed, or it already
   * settled), then remove the `uploading` rows past that point, releasing
   * their reservations. A Staged upload that can still complete is kept.
   */
  sweepStaging(): Promise<StagingSweep>;

  /**
   * The weekly reconciliation of storage with the File registry, under every
   * File owner's prefix in every storage instance. Objects the registry does
   * not know are deleted, once they are old enough that no promotion can
   * still be recording them. Files whose bytes are missing are only
   * reported, to the operator, for a person to resolve: nothing about them
   * changes.
   */
  reconcile(): Promise<Reconciliation>;

  /**
   * Compare the total bytes stored, across every File owner, with the
   * configured alarm threshold. The operator is notified once per crossing:
   * again only after the total fell back to the threshold or below.
   */
  checkStorageAlarm(): Promise<StorageAlarmCheck>;
}

/** A message for Beztack's operator, not for a File owner. */
export type OperatorNotice = { subject: string; text: string };

export type StorageAlarmCheck = {
  totalBytes: number;
  /** `null` when no threshold is configured and the alarm is off. */
  thresholdBytes: number | null;
  /** Whether this check notified the operator. */
  notified: boolean;
};

export type StoredObject = { storageLocation: string; key: string };

export type Reconciliation = {
  /** Objects deleted because the File registry has no File for them. */
  deletedObjects: StoredObject[];
  /** Files not yet purged whose bytes storage does not have. */
  missingFiles: Array<StoredObject & { fileId: string }>;
};

export type StagingSweep = {
  /** Staging objects deleted from storage. */
  deletedObjects: number;
  /** Expired `uploading` rows removed from the File registry. */
  removedUploads: number;
};
