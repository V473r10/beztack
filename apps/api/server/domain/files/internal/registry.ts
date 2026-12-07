import type { FileOwner, FileOwnerType, FileState, OverageNoticeKind } from "../contract";

/** A File owner as the registry's rows name it. */
export type OwnerKey = { ownerType: FileOwnerType; ownerId: string };

export function ownerKey(owner: FileOwner): OwnerKey {
  return { ownerType: owner.type, ownerId: owner.id };
}

/** The File owner a registry row names. */
export function fileOwnerOf(row: OwnerKey): FileOwner {
  return { type: row.ownerType, id: row.ownerId };
}

/** An `uploading` row: a reserved upload whose link was signed. */
export type UploadRecord = {
  id: string;
  ownerType: FileOwnerType;
  ownerId: string;
  uploaderId: string;
  kind: string;
  storageLocation: string;
  /** Declared and reserved size, in bytes. */
  size: number;
  contentType: string;
  expiresAt: Date;
  status: "uploading" | "completed" | "refused";
};

export type FileRecord = {
  id: string;
  uploadId: string;
  ownerType: FileOwnerType;
  ownerId: string;
  uploaderId: string;
  kind: string;
  storageLocation: string;
  key: string;
  /** The stored bytes' size. */
  size: number;
  /** Detected from the bytes when promotion inspected them. */
  contentType: string;
  /** SHA-256 of the stored bytes, hex. `null` when promotion did not inspect. */
  hash: string | null;
  state: FileState;
  createdAt: Date;
  /** When the File went to the trash; `null` unless it is trashed. */
  trashedAt: Date | null;
  /** Who trashed it: its owner's side, or Beztack itself. */
  trashedBy: "owner" | "beztack" | null;
  /**
   * When the File last became pending: at completion, or when restored
   * without Attachments. An Orphaned File is one pending for 24 hours since.
   */
  pendingSince: Date | null;
};

/** A named link from a record to a File. Removed ones are kept for restore. */
export type AttachmentRecord = {
  id: string;
  fileId: string;
  recordType: string;
  recordId: string;
  slot: string;
  createdAt: Date;
  /** `null` while the Attachment is live. */
  removedAt: Date | null;
};

/** Changes to Files and Attachments, made while their File rows are locked. */
export interface LockedFiles {
  /** Lock the File's row until the work ends, and read it. */
  lockFile(fileId: string): Promise<FileRecord | null>;
  /** Live Attachments of one File, or of one record's slot. */
  liveAttachments(
    filter: { fileId: string } | { recordType: string; recordId: string; slot: string },
  ): Promise<AttachmentRecord[]>;
  /** The File's Attachments removed at exactly `at`. */
  attachmentsRemovedAt(fileId: string, at: Date): Promise<AttachmentRecord[]>;
  addAttachment(attachment: AttachmentRecord): Promise<void>;
  setAttachmentRemovedAt(attachmentId: string, at: Date | null): Promise<void>;
  updateFile(
    fileId: string,
    change: Pick<FileRecord, "state" | "trashedAt" | "trashedBy"> &
      Partial<Pick<FileRecord, "pendingSince">>,
  ): Promise<void>;
  /** Remove the File's row and its Attachments, live or removed. */
  deleteFile(fileId: string): Promise<void>;
}

/** A Storage overage, in force while `endedAt` is `null`. Ended ones are kept for the allowance. */
export type OverageRecord = {
  id: string;
  ownerType: FileOwnerType;
  ownerId: string;
  startedAt: Date;
  /** The end of its grace period. */
  readOnlyAt: Date;
  /** Day 180. */
  trashAt: Date;
  consumesAllowance: boolean;
  endedAt: Date | null;
  /** When each notice was claimed: sent, or overtaken by a more urgent one. */
  notices: Partial<Record<OverageNoticeKind, Date>>;
};

/** One File owner's Files and overages, while the owner is locked. */
export interface LockedOwner extends LockedFiles {
  /** The overage in force, or `null`. */
  activeOverage(): Promise<OverageRecord | null>;
  /** The owner's overages, ended or not, whose grace period ended after `since`. */
  overagesWithGraceAfter(since: Date): Promise<OverageRecord[]>;
  addOverage(overage: OverageRecord): Promise<void>;
  updateOverage(
    overageId: string,
    change: Partial<Pick<OverageRecord, "endedAt" | "notices">>,
  ): Promise<void>;
  /** The bytes its quota counts: Files not purged, except the ones Beztack trashed. */
  countedBytes(): Promise<number>;
  /** The Files its quota counts, newest first. */
  countedFilesNewestFirst(): Promise<FileRecord[]>;
}

/** A File owner's usage, as measured when reserving an upload. */
export type OwnerUsage = {
  /** Pending Files of the upload's kind plus uploads of that kind in flight. */
  pendingOfKind: number;
  /** Files of the upload's kind not purged plus uploads of that kind in flight. */
  filesOfKind: number;
  /**
   * Bytes of Files not purged, except Files Beztack trashed, plus bytes
   * reserved by uploads in flight.
   */
  storedBytes: number;
  /** The part of `storedBytes` the upload's Uploader put there. */
  uploaderBytes: number;
};

/**
 * A last check of a completed upload against its owner's Storage quota, for
 * a File stored bigger than its reservation (a re-encoded image). The
 * registry runs it under the File owner's lock, the one `reserveUpload`
 * takes, with the owner's usage without this upload: `storedBytes` counts
 * Files the quota counts and the other uploads in flight since
 * `inFlightSince`. A refusal settles the upload as refused instead.
 */
export type QuotaCheck<Refusal> = {
  inFlightSince: Date;
  refusal: (usage: { storedBytes: number }) => Promise<Refusal | null>;
};

/** What to do with an upload once its row is locked. */
export type UploadDecision<Refusal = never> =
  | { status: "completed"; file: FileRecord; quotaCheck?: QuotaCheck<Refusal> }
  | { status: "refused" };

/**
 * The File registry as the Files module needs it. Two adapters: Postgres in
 * production and in `*.db.test.ts`, and the in-memory world in `testing.ts`.
 */
export interface FileRegistry {
  /**
   * In one transaction, serialized per File owner: measure the owner's usage,
   * pass it to `check`, and add the upload only when `check` returns `null`.
   * Uploads still in flight (status `uploading` and `inFlightSince` < link
   * expiry) count as reserved; expired ones count for nothing.
   */
  reserveUpload<Refusal>(
    input: { upload: UploadRecord; inFlightSince: Date },
    check: (usage: OwnerUsage) => Refusal | null,
  ): Promise<Refusal | null>;

  findUpload(uploadId: string): Promise<UploadRecord | null>;

  /**
   * Lock the upload's row, run `decide`, and apply its decision in the same
   * transaction. Concurrent calls for one upload id run one after the other.
   * A completion with a `quotaCheck` that refuses answers that refusal.
   */
  settleUpload<T>(
    uploadId: string,
    decide: (upload: UploadRecord | null) => Promise<{ decision: UploadDecision<T>; result: T }>,
  ): Promise<T>;

  findFile(fileId: string): Promise<FileRecord | null>;

  /**
   * Run `work` in one transaction. Files it locks stay locked until it ends,
   * so a File being attached is never removed by a concurrent cleanup.
   */
  withLockedFiles<T>(work: (locked: LockedFiles) => Promise<T>): Promise<T>;

  /** A record's live Attachments with their Files, oldest first. */
  findAttachments(record: {
    recordType: string;
    recordId: string;
  }): Promise<Array<{ attachment: AttachmentRecord; file: FileRecord }>>;

  /** A File's live Attachments, without locking anything: for reading. */
  findFileAttachments(fileId: string): Promise<AttachmentRecord[]>;

  /**
   * Delete the `uploading` rows whose link expired before `before`, and
   * answer how many went.
   */
  removeExpiredUploads(before: Date): Promise<number>;

  /**
   * Ids of the Files in `state` since before `before`: by `trashedAt` or
   * `pendingSince`. Read without locks: callers lock each
   * File and check again.
   */
  findFileIds(filter: { state: "trashed" | "pending"; before: Date }): Promise<string[]>;

  /** Id and key of every File in the storage location not yet `purged`. */
  listFileKeys(storageLocation: string): Promise<Array<{ id: string; key: string }>>;

  /**
   * Run `work` in one transaction holding the File owner's lock, the one
   * `reserveUpload` takes, so usage cannot change underneath it.
   */
  withLockedOwner<T>(owner: OwnerKey, work: (locked: LockedOwner) => Promise<T>): Promise<T>;

  /** The owner's overage in force, or `null`. Read without locks. */
  findActiveOverage(owner: OwnerKey): Promise<OverageRecord | null>;

  /** Every File owner with a File not purged, or an overage in force. */
  findOwners(): Promise<OwnerKey[]>;

  /** The bytes the owner's quota counts: Files not purged, except those Beztack trashed. */
  sumStoredBytes(owner: OwnerKey): Promise<number>;

  /**
   * The owner's Files in any state but `purged`, counted and summed per
   * Uploader, in no particular order.
   */
  sumStoredBytesByUploader(
    owner: OwnerKey,
  ): Promise<Array<{ uploaderId: string; fileCount: number; totalSize: number }>>;

  /** The owner's Files one Uploader put there, any state but `purged`, newest first. */
  findUploaderFiles(filter: OwnerKey & { uploaderId: string }): Promise<FileRecord[]>;

  /**
   * Trash, by Beztack at `at`, every pending or attached File of the owner,
   * leaving their Attachments live. Answers how many it trashed.
   */
  trashOwnerFiles(owner: OwnerKey, at: Date): Promise<number>;

  /**
   * Replace `uploaderId` on every organization's Files with a pseudonym, one
   * per organization: `pseudonym` gets the Uploader ids already on that
   * organization's Files and names a new one. Serialized per organization
   * with upload reservations. Then delete every upload row of `uploaderId`.
   */
  replaceUploader(
    uploaderId: string,
    pseudonym: (taken: string[]) => string,
  ): Promise<Array<{ organizationId: string; uploaderId: string }>>;

  /** The total size of every File in any state but `purged`. */
  totalStoredBytes(): Promise<number>;

  /**
   * Raise or clear the storage alarm, and answer whether this call changed
   * it. Concurrent calls change it once.
   */
  setStorageAlarm(raised: boolean, at: Date): Promise<boolean>;
}
