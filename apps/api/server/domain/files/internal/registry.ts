import type { FileOwnerType, FileState } from "../contract";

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
};

/** A File owner's usage, as measured when reserving an upload. */
export type OwnerUsage = {
  /** Pending Files of the upload's kind plus uploads of that kind in flight. */
  pendingOfKind: number;
  /** Files of the upload's kind not purged plus uploads of that kind in flight. */
  filesOfKind: number;
  /** Bytes of Files not purged plus bytes reserved by uploads in flight. */
  storedBytes: number;
  /** The part of `storedBytes` the upload's Uploader put there. */
  uploaderBytes: number;
};

/** What to do with an upload once its row is locked. */
export type UploadDecision = { status: "completed"; file: FileRecord } | { status: "refused" };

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
   */
  settleUpload<T>(
    uploadId: string,
    decide: (upload: UploadRecord | null) => Promise<{ decision: UploadDecision; result: T }>,
  ): Promise<T>;

  findFile(fileId: string): Promise<FileRecord | null>;

  /**
   * Delete the `uploading` rows whose link expired before `before`, and
   * answer how many went.
   */
  removeExpiredUploads(before: Date): Promise<number>;

  /** Id and key of every File in the storage location not yet `purged`. */
  listFileKeys(storageLocation: string): Promise<Array<{ id: string; key: string }>>;

  /** The total size of the owner's Files in any state but `purged`. */
  sumStoredBytes(owner: { ownerType: FileOwnerType; ownerId: string }): Promise<number>;

  /** The total size of every File in any state but `purged`. */
  totalStoredBytes(): Promise<number>;

  /**
   * Raise or clear the storage alarm, and answer whether this call changed
   * it. Concurrent calls change it once.
   */
  setStorageAlarm(raised: boolean, at: Date): Promise<boolean>;
}
