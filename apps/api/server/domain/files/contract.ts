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
 * - Records reach Files only through Attachments (ADR 0008). Attaching a
 *   Pending File makes it attached; a File may have several Attachments.
 *   An Attachment is refused when the File's owner is not the owner of the
 *   caller's current context, whatever the record type's change check says.
 * - Whoever may change a record may remove its Attachments. Removing a File's
 *   last Attachment trashes it, keeping that Attachment so restoring the File
 *   puts it back; a File never goes back to pending.
 * - Attaching and removing Attachments lock the File rows they change.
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
  type RecordAccess,
  type RecordTypeDeclaration,
  type StorageInstance,
} from "@beztack/files";

export type FileOwner = { type: FileOwnerType; id: string };

export type FileState = "pending" | "attached" | "trashed" | "purged";

/** A record of the Derived project: its record type, as declared, and its id. */
export type RecordRef = { type: string; id: string };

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

/** A record's Attachment, as the record reads it: the File through its stable link. */
export type AttachmentSummary = { slot: string; file: FileSummary };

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
  | "file_not_found"
  | "unknown_record_type"
  | "invalid_slot"
  | "record_access_denied"
  | "file_owner_mismatch"
  | "attachment_not_found"
  | "restore_not_allowed";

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
  unknown_record_type: 400,
  invalid_slot: 400,
  record_access_denied: 403,
  file_owner_mismatch: 403,
  attachment_not_found: 404,
  restore_not_allowed: 403,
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

  /**
   * Attach a Pending or attached File to a record under a slot name, such as
   * `photo`. Needs the record type's change check and a File of the caller's
   * current File owner. With `replace`, the slot's other Attachments are
   * removed in the same step, trashing any File left without one.
   * Attaching the same File to the same slot twice changes nothing.
   */
  attach(input: {
    actor: FilesActor;
    fileId: string;
    record: RecordRef;
    slot: string;
    replace?: boolean;
  }): Promise<FileSummary>;

  /**
   * Remove one Attachment, with the record type's change check. Removing the
   * File's last Attachment trashes the File.
   */
  detach(input: {
    actor: FilesActor;
    fileId: string;
    record: RecordRef;
    slot: string;
  }): Promise<FileSummary>;

  /** A record's Attachments, oldest first, with the record type's read check. */
  attachments(input: { actor: FilesActor; record: RecordRef }): Promise<AttachmentSummary[]>;

  /**
   * Take a Trashed File out of the trash, with the Attachments removed when it
   * was trashed. An Organization admin restores an organization's Files; a
   * user restores their own.
   */
  restore(input: { actor: FilesActor; fileId: string }): Promise<FileSummary>;

  /** Where `/files/<id>` sends a reader. Public Files only, for now. */
  resolveLink(fileId: string): Promise<FileLink>;

  /**
   * The bytes a File owner keeps, as its Storage quota counts them: every
   * File not yet purged, Trashed Files included (ADR 0008). Uploads not yet
   * completed are not Files and do not count.
   */
  storageUsed(owner: FileOwner): Promise<number>;
}
