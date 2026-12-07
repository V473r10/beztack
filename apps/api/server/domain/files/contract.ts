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
 * - Records reach Files only through Attachments (ADR 0008). Attaching a
 *   Pending File makes it attached; a File may have several Attachments.
 *   An Attachment is refused when the File's owner is not the owner of the
 *   caller's current context, whatever the record type's change check says.
 * - Whoever may change a record may remove its Attachments. Removing a File's
 *   last Attachment trashes it, keeping that Attachment so restoring the File
 *   puts it back; a File never goes back to pending.
 * - Attaching and removing Attachments lock the File rows they change.
 * - Trashing an attached File needs the change check of every record it is
 *   attached to, from inside its File owner; its Attachments are removed at
 *   the moment of trashing, so restoring puts back exactly those. A Pending
 *   File is trashed by its Uploader (still inside its owner) or an
 *   Organization admin. A trashed File's link answers "unavailable".
 * - Whoever may restore a Trashed File may purge it, with an explicit
 *   confirmation. Purging deletes the bytes, then the registry row with its
 *   Attachments. Trashed Files count toward the Storage quota until then.
 * - The daily cleanup purges Files trashed longer than the retention period
 *   (30 days) and removes Orphaned Files, pending for 24 hours since they
 *   became pending (at completion, or when restored without Attachments).
 *   Each File is locked and checked again before it goes, so a File being
 *   attached at that moment is kept.
 * - A kind's visibility is its storage instance's: a kind stored on an
 *   instance of the other visibility is refused when the instance is built.
 * - A Private File is never served from a permanent URL. `/files/<id>` runs
 *   the read check of each record it is attached to (a Pending File: only
 *   its Uploader) and sends an allowed reader to a link that expires within
 *   minutes, signed by the backend or, for one that cannot sign, by Beztack
 *   for `/files/<id>` itself. Every refusal reads like a missing File.
 * - A File keeps its Uploader after they leave the organization. An
 *   Organization admin lists the organization's Files by Uploader, former
 *   members included, and trashes or purges one Uploader's Files together:
 *   each File with the usual permissions, purge only with a confirmation.
 * - Deleting a File owner (Better Auth's `beforeDelete` hooks) trashes every
 *   File it holds, by Beztack: their Attachments stay, and the daily cleanup
 *   purges them when the retention period ends. Deleting a user also
 *   replaces their Uploader id, in every organization they uploaded to, with
 *   a pseudonym per organization (`former-member-<n>`, "Former member #n"),
 *   and forgets their uploads, so no registry row names them as Uploader.
 *   Those Files stay with the organization.
 * - Storage overage (ADR 0010): `recalculateOverage` compares usage with the
 *   quota and is the only way an overage starts or ends; billing changes,
 *   purges, upload requests and the daily step (every owner storing Files,
 *   so a Membership that lapses with no billing event is noticed) call it. Uploads (and
 *   completions in flight) stop at once. Grace is the tier's (30 days by
 *   default), capped by what is left of 30 days per rolling 12 months; a
 *   catalog edit's grace does not draw from it. After the grace period,
 *   attaching and restoring are refused and Public Files answer a
 *   placeholder; reads, detaching (which trashes a File's last Attachment),
 *   trash and purge still work. At day 180, once the
 *   1-day notice went out at least 12 hours earlier, Beztack trashes the
 *   newest Files until the owner is back under its quota: they stop counting,
 *   keep their Attachments, and restoring one needs room under the quota.
 * - Overage notices go out once each: at the start, 3 days before a grace
 *   period longer than 3 days ends, and 30, 7 and 1 days before day 180. A
 *   step that missed days sends only the most urgent one.
 */

import type { FileOwnerType, FileVisibility } from "@beztack/files";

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
  type LinkSigner,
  type PrivateStorageInstance,
  type PublicStorageInstance,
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

/** A record's Attachment, as the record reads it: the File through its stable link. */
export type AttachmentSummary = { slot: string; file: FileSummary };

/**
 * How `/files/<id>` answers a reader. `redirect` is a Public File's storage
 * URL, the same for everyone and cacheable. `signed` is a Private File's link
 * for this reader only, which expires at `expiresAt`. `stream` serves the
 * bytes from Beztack itself.
 */
export type FileLink =
  | { type: "redirect"; url: string }
  /** A Public File of a File owner whose overage made its Files read-only. */
  | { type: "placeholder" }
  | { type: "signed"; url: string; expiresAt: Date }
  | {
      type: "stream";
      body: ReadableStream<Uint8Array>;
      contentType: string;
      size: number;
      /** A private stream must not be cached for other readers. */
      visibility: FileVisibility;
    };

/** The query of a link Beztack signed to `/files/<id>`. */
export type SignedLinkQuery = { expires: string; signature: string };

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
  | "file_not_found"
  | "unknown_record_type"
  | "invalid_slot"
  | "record_access_denied"
  | "file_owner_mismatch"
  | "attachment_not_found"
  | "restore_not_allowed"
  | "trash_not_allowed"
  | "purge_not_allowed"
  | "purge_confirmation_required"
  | "storage_overage"
  | "storage_read_only"
  | "organization_admin_required";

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
  unknown_record_type: 400,
  invalid_slot: 400,
  record_access_denied: 403,
  file_owner_mismatch: 403,
  attachment_not_found: 404,
  restore_not_allowed: 403,
  trash_not_allowed: 403,
  purge_not_allowed: 403,
  purge_confirmation_required: 400,
  storage_overage: 409,
  storage_read_only: 409,
  organization_admin_required: 403,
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
   * record a Pending File. Only the Uploader completes, once. A File stored
   * bigger than its reservation (a re-encoded image) must still fit under
   * the Storage quota, checked under the File owner's lock, or it is refused
   * with `storage_quota_reached`: uploads never start an overage (ADR 0010).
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
   * File's last Attachment trashes the File. Allowed while the File owner's
   * overage makes its Files read-only, as trashing is.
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
   * Move a File to the trash: it stops being served at once, and keeps
   * counting toward its owner's Storage quota until it is purged. A Pending
   * File is trashed by its Uploader or an Organization admin of its owner.
   */
  trash(input: { actor: FilesActor; fileId: string }): Promise<FileSummary>;

  /**
   * Take a Trashed File out of the trash, with the Attachments removed when it
   * was trashed. An Organization admin restores an organization's Files; a
   * user restores their own.
   */
  restore(input: { actor: FilesActor; fileId: string }): Promise<FileSummary>;

  /**
   * Remove a Trashed File for good: its bytes and its registry row. Only who
   * may restore it may purge it, and only with `confirm: true`.
   */
  purge(input: { actor: FilesActor; fileId: string; confirm: boolean }): Promise<void>;

  /**
   * An Organization admin's view of the Active organization's Files by
   * Uploader: each Uploader's File count and total size, as the Storage quota
   * counts them (Trashed Files included). Uploaders who are no longer
   * members are listed too, marked `formerMember`; `formerMembers: true`
   * lists only them. Largest total first.
   */
  uploaders(input: { actor: FilesActor; formerMembers?: boolean }): Promise<UploaderUsage[]>;

  /**
   * The Files one Uploader keeps in the Active organization, newest first,
   * with their count and total size. For Organization admins, like
   * `uploaders`.
   */
  uploaderFiles(input: { actor: FilesActor; uploaderId: string }): Promise<UploaderFiles>;

  /**
   * Trash every File one Uploader keeps in the Active organization, for an
   * Organization admin. Each File is trashed as `trash` would, with the usual
   * permissions: a File the admin may not trash (one of its records refuses
   * the change) stays, and is reported in `refused`.
   */
  trashUploaderFiles(input: { actor: FilesActor; uploaderId: string }): Promise<UploaderTrash>;

  /**
   * Purge every Trashed File one Uploader keeps in the Active organization,
   * for an Organization admin, only with `confirm: true`. Files not in the
   * trash are left alone: trash them first.
   */
  purgeUploaderFiles(input: {
    actor: FilesActor;
    uploaderId: string;
    confirm: boolean;
  }): Promise<UploaderPurge>;

  /**
   * Before an organization is deleted: trash every File it owns, by Beztack.
   * Their Attachments stay, so restoring one needs no change to records; the
   * daily cleanup purges them when the retention period ends.
   */
  organizationDeleted(organizationId: string): Promise<{ trashedFiles: number }>;

  /**
   * Before a user is deleted: trash every File they own, as for an
   * organization. In every organization they uploaded Files to, replace
   * them as Uploader with that organization's next pseudonym,
   * `former-member-<n>`, so its admins still see those Files together, as a
   * former member's. Their uploads not yet completed are forgotten.
   */
  userDeleted(userId: string): Promise<{
    trashedFiles: number;
    /** The pseudonym that replaced them in each organization. */
    pseudonyms: Array<{ organizationId: string; uploaderId: string }>;
  }>;

  /**
   * Where `/files/<id>` sends a reader. A Public File goes to its storage URL
   * (or its bytes). A Private File goes to a link that expires shortly, only
   * for a `viewer` the read check of one of its records allows, or, while it
   * is pending, for its Uploader. `viewer` is asked only for Private Files,
   * and answers `null` for an anonymous reader. A link Beztack signed comes
   * back with its `signed` query and is served while it has not expired.
   * Every refusal is `file_not_found`, so it never tells whether the File
   * exists. A Public File of an owner whose Files are read-only answers a
   * placeholder.
   */
  resolveLink(
    fileId: string,
    options?: { viewer?: () => Promise<FilesActor | null>; signed?: SignedLinkQuery },
  ): Promise<FileLink>;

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
   * Part of the daily cleanup: purge every File trashed longer ago than the
   * retention period, bytes and row.
   */
  purgeExpiredTrash(): Promise<{ purgedFiles: number }>;

  /**
   * Part of the daily cleanup: remove every Orphaned File, a File still
   * pending 24 hours after it became pending, bytes and row. Each is locked
   * and checked again first, so a File being attached is never removed.
   */
  removeOrphanedFiles(): Promise<{ removedFiles: number }>;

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

  /**
   * Compare the File owner's usage with its Storage quota: the only way a
   * Storage overage starts or ends. Run it whenever what the owner's
   * entitlements contribute changes. `catalog_edit` is for a Pricing catalog
   * change, whose grace period does not use up the owner's allowance.
   * Answers the overage in force afterwards, or `null`.
   */
  recalculateOverage(input: {
    owner: FileOwner;
    cause?: OverageCause;
  }): Promise<StorageOverage | null>;

  /**
   * Recalculate every File owner storing Files, for a change that may move
   * many quotas at once, such as a Pricing catalog edit.
   */
  recalculateAllOverages(input: {
    cause: OverageCause;
  }): Promise<{ started: number; ended: number }>;

  /** The File owner's Storage overage in force, or `null`. */
  storageOverage(owner: FileOwner): Promise<StorageOverage | null>;

  /**
   * What a change in contributions would do, before it is made: the File
   * owners it would put over their Storage quota, or further over it, and
   * their excess. Nothing changes; once the change is made,
   * `recalculateOverage` or `recalculateAllOverages` starts their overages.
   * Every File owner storing Files is checked, or only `change.owners`.
   */
  previewQuotaChange(input: { change: ContributionChange }): Promise<QuotaChangePreview>;

  /**
   * The daily overage step: recalculate every File owner storing Files or in
   * an overage (starting the overages of owners whose Membership lapsed with
   * no billing event, ending those back under their quota), send the notices
   * that are due, and at day 180 trash the newest Files of those still over.
   */
  stepOverages(): Promise<OverageStep>;
}

/**
 * A change in what one entitlement contributes to Storage quotas: a tier's
 * catalog row whose `storageBytes` an App admin edits, later a seat removed.
 * Every contribution of that `kind` and `id` (and, when given, `source`)
 * contributes `bytes` afterwards.
 */
export type ContributionChange = {
  /** The kind of entitlement, such as `tier` or `seat`. */
  kind: string;
  /** Which one, such as the tier `pro` or the seat `seat_1`. */
  id: string;
  /** What sets it, such as one Pricing catalog row of the tier. Any, when omitted. */
  source?: string;
  /** What it contributes after the change, in bytes. A removal contributes 0. */
  bytes: number | "unlimited";
  /** Only these File owners, such as the organization losing a seat. Every one, when omitted. */
  owners?: FileOwner[];
};

/** A File owner a change in contributions would put over its quota, or further over. */
export type QuotaChangeOwner = {
  owner: FileOwner;
  /** In bytes, as the quota counts them. */
  usedBytes: number;
  /** The quota after the change, in bytes. */
  quotaBytes: number;
  /** How far over the quota it would be: `usedBytes - quotaBytes`. */
  excessBytes: number;
};

export type QuotaChangePreview = {
  owners: QuotaChangeOwner[];
  /** Their excess in total, in bytes. */
  excessBytes: number;
};

/**
 * What made the quota drop. `entitlements` covers a Downgrade, a
 * cancellation, an unpaid period, a revocation and an Admin tier override
 * removed or lowered. `catalog_edit` is Beztack's own change.
 */
export type OverageCause = "entitlements" | "catalog_edit";

/**
 * A File owner storing more than its Storage quota (ADR 0010). Uploads stop
 * at once; Files are read-only from `readOnlyAt`; at `trashAt` (day 180)
 * Beztack trashes the newest Files until the owner is back under the quota.
 */
export type StorageOverage = {
  owner: FileOwner;
  startedAt: Date;
  /**
   * The end of the grace period. Equal to `startedAt` when the owner's
   * allowance of grace days in the last 12 months was used up.
   */
  readOnlyAt: Date;
  trashAt: Date;
  /** Whether its grace period draws from the owner's yearly allowance. */
  consumesAllowance: boolean;
  phase: "grace" | "read_only";
};

/** The notices of an overage, each sent once. */
export type OverageNoticeKind =
  | "started"
  | "grace_ending"
  | "trash_in_30_days"
  | "trash_in_7_days"
  | "trash_in_1_day";

/** What a File owner is told about its overage. */
export type OverageNotice = {
  kind: OverageNoticeKind;
  overage: StorageOverage;
  usedBytes: number;
  quotaBytes: number;
};

export type OverageStep = {
  /** Overages that started, such as when a Membership lapsed on its date. */
  started: number;
  /** Overages that ended because their owner was back under its quota. */
  ended: number;
  /** Notices sent. */
  notices: number;
  /** Files Beztack trashed at day 180. */
  trashedFiles: number;
};

/** What one Uploader keeps in an organization. */
export type UploaderUsage = {
  uploaderId: string;
  /** Whether the Uploader is no longer a member of the organization. */
  formerMember: boolean;
  fileCount: number;
  /** In bytes. */
  totalSize: number;
};

export type UploaderFiles = UploaderUsage & { files: FileSummary[] };

export type UploaderTrash = {
  trashedFiles: number;
  /** Files left out of the trash, and why. */
  refused: Array<{ fileId: string; code: FilesErrorCode; message: string }>;
};

export type UploaderPurge = {
  purgedFiles: number;
  /** In bytes. */
  freedSize: number;
};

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
