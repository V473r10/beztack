import { randomUUID } from "node:crypto";
import {
  type ContributionChange,
  FILE_CACHE_MAX_AGE_SECONDS,
  type FileKindDeclaration,
  type FilesActor,
  type FileLink,
  type FileOwner,
  type Files,
  FilesError,
  type FilesDeclaration,
  type FileSummary,
  type RecordAccess,
  type RecordRef,
  type RecordTypeDeclaration,
  type OperatorNotice,
  type OverageCause,
  type OverageNotice,
  type OverageNoticeKind,
  type OverageStep,
  type QuotaChangePreview,
  type Reconciliation,
  type StorageOverage,
  type StagingSweep,
  type StorageInstance,
  type UploaderPurge,
  type UploaderTrash,
  type UploadLink,
} from "./contract";
import { inspect, inspects } from "./internal/inspection";
import type {
  AttachmentRecord,
  FileRecord,
  FileRegistry,
  LockedFiles,
  LockedOwner,
  OverageRecord,
  UploadRecord,
} from "./internal/registry";

/** How long an upload link stays valid. */
export const UPLOAD_LINK_TTL_SECONDS = 5 * 60;

/**
 * How long after its link expires an upload may still be completed: a PUT
 * that started before expiry can finish after it. Until then the upload
 * still counts against the Pending File cap.
 */
export const COMPLETION_GRACE_MS = 5 * 60 * 1000;

/** How long a Private File's link stays valid: shortly, so a forwarded one dies. */
export const PRIVATE_LINK_TTL_SECONDS = 5 * 60;

export const DEFAULT_PENDING_FILE_CAP = 50;

export const DEFAULT_FILE_CAP = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a File may stay pending before it is an Orphaned File and removed. */
export const ORPHAN_AFTER_MS = DAY_MS;

/** How long a Trashed File can be restored before the daily cleanup purges it. */
export const DEFAULT_TRASH_RETENTION_MS = 30 * DAY_MS;

/** A tier's grace period when the Pricing catalog sets none. */
export const DEFAULT_GRACE_DAYS = 30;

/** The grace days a File owner may use up per rolling 12 months (ADR 0010). */
export const GRACE_ALLOWANCE_DAYS = 30;

const ALLOWANCE_WINDOW_MS = 365 * DAY_MS;

/** How long after an overage starts Beztack trashes the newest Files. */
export const TRASH_AFTER_DAYS = 180;

/** How long before the grace period ends its notice goes out. */
export const GRACE_ENDING_NOTICE_DAYS = 3;

/** The notices before day 180, most urgent last. */
const TRASH_NOTICES: ReadonlyArray<{ kind: OverageNoticeKind; days: number }> = [
  { kind: "trash_in_30_days", days: 30 },
  { kind: "trash_in_7_days", days: 7 },
  { kind: "trash_in_1_day", days: 1 },
];

/**
 * How long before trashing the 1-day notice must have gone out: a daily job
 * that missed days sends it first and trashes on a later run.
 */
export const LAST_NOTICE_LEAD_MS = 12 * 60 * 60 * 1000;

const STAGING_PREFIX = "staging/";

/** Where Files live: every File owner's prefix sits under one of these. */
const OWNER_PREFIXES = ["orgs/", "users/"] as const;

/**
 * How old an object the registry does not know must be before
 * reconciliation deletes it. Promotion writes the bytes before the File row
 * commits, so a newer object may be a File still being recorded.
 */
export const RECONCILE_MIN_AGE_MS = 60 * 60 * 1000;

function stagingKey(uploadId: string): string {
  return `${STAGING_PREFIX}${uploadId}`;
}

/** The File owner's prefix: only Beztack ever writes under it. */
function ownerPrefix(owner: FileOwner): string {
  return owner.type === "organization" ? `orgs/${owner.id}` : `users/${owner.id}`;
}

/** Every object under `prefix`, following the adapter's pages. */
async function* listKeys(instance: StorageInstance, prefix: string) {
  let cursor: string | undefined;
  do {
    const page = await instance.adapter.list({ prefix, cursor });
    yield* page.items;
    cursor = page.cursor;
  } while (cursor);
}

function filePath(fileId: string): string {
  return `/files/${fileId}`;
}

const KB = 1024;
const MB = KB * KB;

/** "800 bytes", "12.5 KB", "5 MB". */
function formatBytes(bytes: number): string {
  if (bytes < KB) {
    return `${bytes} bytes`;
  }
  const [value, unit] = bytes < MB ? [bytes / KB, "KB"] : [bytes / MB, "MB"];
  return `${Number(value.toFixed(1))} ${unit}`;
}

function describeTypes(types: readonly string[]): string {
  if (types.length <= 1) {
    return types[0] ?? "no types";
  }
  return `${types.slice(0, -1).join(", ")} or ${types.at(-1)}`;
}

/** `image/JPEG; charset=x` → `image/jpeg`. */
function baseType(type: string): string {
  return type.split(";")[0]?.trim().toLowerCase() ?? "";
}

export type FilesDependencies = {
  /** File kinds and storage. Default: no kinds, so every upload is refused. */
  declaration?: FilesDeclaration;
  /** The File registry. Default: one that refuses every call. */
  registry?: FileRegistry;
  /**
   * The File owner's Storage quota in bytes, `null` when unlimited. Read on
   * every request, so an upgrade raises the room at once. Default: 0 bytes.
   */
  storageQuota?: (input: {
    owner: FileOwner;
    /** The signed-in user asking; `null` for jobs and billing events. */
    actorUserId: string | null;
  }) => Promise<number | null>;
  /**
   * The File owner's Storage quota in bytes before and after a change in
   * what an entitlement contributes, `null` when unlimited. Default: refuse,
   * so a change is never previewed as harmless by mistake.
   */
  storageQuotaChange?: (input: {
    owner: FileOwner;
    change: ContributionChange;
  }) => Promise<{ before: number | null; after: number | null }>;
  /** The grace period, in days, of the File owner's tier. Default: 30. */
  graceDays?: (owner: FileOwner) => Promise<number>;
  /** Tell a File owner about its overage. Default: refuse, so no notice is lost silently. */
  notifyOwner?: (notice: OverageNotice) => Promise<void>;
  /**
   * A member's Storage allowance inside an organization's quota, in bytes,
   * or `null` when they have none. Passing it refuses only that member's
   * uploads; it never makes the organization over its quota. Default: no
   * member has one (no seat tiers exist yet).
   */
  storageAllowance?: (input: { organizationId: string; userId: string }) => Promise<number | null>;
  /** Membership check for organization-owned kinds. Default: nobody is a member. */
  isMember?: (userId: string, organizationId: string) => Promise<boolean>;
  /** Organization admin check for restoring. Default: nobody is an admin. */
  isOrganizationAdmin?: (userId: string, organizationId: string) => Promise<boolean>;
  /**
   * Where the browser relays bytes when the backend signs no links. Default:
   * the API's relay route, relative, for the client to resolve against the
   * API's URL.
   */
  relayUrl?: (uploadId: string) => string;
  /** How long Trashed Files are kept. Default: 30 days. */
  trashRetentionMs?: number;
  /** The storage alarm's threshold, in bytes. Default: no alarm. */
  storageAlarmBytes?: number;
  /** Tell Beztack's operator. Default: refuse, so a notice is never lost silently. */
  notifyOperator?: (notice: OperatorNotice) => Promise<void>;
  now?: () => Date;
  newId?: () => string;
};

const refusingRegistry: FileRegistry = {
  reserveUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  findUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  settleUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  findFile: () => Promise.reject(new Error("Files: no File registry configured")),
  findFileIds: () => Promise.reject(new Error("Files: no File registry configured")),
  withLockedFiles: () => Promise.reject(new Error("Files: no File registry configured")),
  findAttachments: () => Promise.reject(new Error("Files: no File registry configured")),
  findFileAttachments: () => Promise.reject(new Error("Files: no File registry configured")),
  listFileKeys: () => Promise.reject(new Error("Files: no File registry configured")),
  removeExpiredUploads: () => Promise.reject(new Error("Files: no File registry configured")),
  totalStoredBytes: () => Promise.reject(new Error("Files: no File registry configured")),
  setStorageAlarm: () => Promise.reject(new Error("Files: no File registry configured")),
  withLockedOwner: () => Promise.reject(new Error("Files: no File registry configured")),
  findActiveOverage: () => Promise.reject(new Error("Files: no File registry configured")),
  findOwners: () => Promise.reject(new Error("Files: no File registry configured")),
  sumStoredBytes: () => Promise.reject(new Error("Files: no File registry configured")),
  findUploaderFiles: () => Promise.reject(new Error("Files: no File registry configured")),
  sumStoredBytesByUploader: () => Promise.reject(new Error("Files: no File registry configured")),
  trashOwnerFiles: () => Promise.reject(new Error("Files: no File registry configured")),
  replaceUploader: () => Promise.reject(new Error("Files: no File registry configured")),
};

const PSEUDONYM_PATTERN = /^former-member-(\d+)$/;

/**
 * The next pseudonym of an organization's deleted Uploaders, after the
 * highest one its Files already carry: `former-member-<n>`.
 */
export function nextPseudonym(taken: string[]): string {
  const highest = Math.max(
    0,
    ...taken.map((uploaderId) => Number(PSEUDONYM_PATTERN.exec(uploaderId)?.[1] ?? 0)),
  );
  return `former-member-${highest + 1}`;
}

function toSummary(file: FileRecord): FileSummary {
  return {
    id: file.id,
    kind: file.kind,
    owner: { type: file.ownerType, id: file.ownerId },
    uploaderId: file.uploaderId,
    size: file.size,
    type: file.contentType,
    hash: file.hash,
    state: file.state,
    path: filePath(file.id),
  };
}

/** A slot names where on a record a File goes, such as `photo`. */
const SLOT_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** Every dependency is optional and fails closed when omitted. */
export function createFiles(dependencies: FilesDependencies = {}): Files {
  const declaration = dependencies.declaration ?? { storage: {}, kinds: {} };
  const registry = dependencies.registry ?? refusingRegistry;
  const isMember = dependencies.isMember ?? (async () => false);
  const isOrganizationAdmin = dependencies.isOrganizationAdmin ?? (async () => false);
  const storageQuota = dependencies.storageQuota ?? (async () => 0);
  const storageAllowance = dependencies.storageAllowance ?? (async () => null);
  const relayUrl = dependencies.relayUrl ?? ((uploadId) => `/api/files/uploads/${uploadId}`);
  const storageAlarmBytes = dependencies.storageAlarmBytes ?? null;
  const trashRetentionMs = dependencies.trashRetentionMs ?? DEFAULT_TRASH_RETENTION_MS;
  const notifyOperator =
    dependencies.notifyOperator ??
    (() => Promise.reject(new Error("Files: no way to notify the operator configured")));
  const graceDays = dependencies.graceDays ?? (async () => DEFAULT_GRACE_DAYS);
  const storageQuotaChange =
    dependencies.storageQuotaChange ??
    (() => Promise.reject(new Error("Files: no way to read a quota change configured")));
  const notifyOwner =
    dependencies.notifyOwner ??
    (() => Promise.reject(new Error("Files: no way to notify File owners configured")));
  const now = dependencies.now ?? (() => new Date());
  const newId = dependencies.newId ?? (() => randomUUID());

  const instances = new Map<string, StorageInstance>();
  function storage(name: string): StorageInstance {
    let instance = instances.get(name);
    if (!instance) {
      const create = declaration.storage[name];
      if (!create) {
        throw new Error(`Files: no storage instance named "${name}" is declared`);
      }
      instance = create();
      for (const [kindName, kind] of Object.entries(declaration.kinds)) {
        if (kind.storage === name && kind.visibility !== instance.visibility) {
          throw new Error(
            `Files: the ${kind.visibility} kind "${kindName}" is stored on "${name}", a ${instance.visibility} storage instance. A kind's storage instance must have its visibility.`,
          );
        }
      }
      instances.set(name, instance);
    }
    return instance;
  }

  function fileKind(name: string): FileKindDeclaration {
    const kind = Object.hasOwn(declaration.kinds, name) ? declaration.kinds[name] : undefined;
    if (!kind) {
      throw new FilesError("unknown_file_kind", `There is no file kind named "${name}".`);
    }
    return kind;
  }

  async function resolveOwner(
    kind: FileKindDeclaration,
    actor: { userId: string; activeOrganizationId?: string | null },
  ): Promise<FileOwner> {
    if (kind.owner === "user") {
      return { type: "user", id: actor.userId };
    }
    const organizationId = actor.activeOrganizationId;
    if (!organizationId) {
      throw new FilesError(
        "organization_required",
        `Create an organization first: ${kind.label.toLowerCase()} belong to an organization.`,
      );
    }
    if (!(await isMember(actor.userId, organizationId))) {
      throw new FilesError("not_a_member", "You are not a member of this organization.");
    }
    return { type: "organization", id: organizationId };
  }

  function checkSizeAndType(kind: FileKindDeclaration, size: number, type: string): void {
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new FilesError("invalid_size", "The file is empty or its size is unknown.");
    }
    if (size > kind.maxSize) {
      throw new FilesError(
        "file_too_large",
        `${kind.label} can be up to ${formatBytes(kind.maxSize)}; this file is ${formatBytes(size)}.`,
      );
    }
    if (!kind.types.includes(baseType(type))) {
      throw new FilesError(
        "type_not_allowed",
        `${kind.label} must be ${describeTypes(kind.types)}; this file is ${type || "of an unknown type"}.`,
      );
    }
  }

  function recordType(name: string): RecordTypeDeclaration {
    const records = declaration.records ?? {};
    const type = Object.hasOwn(records, name) ? records[name] : undefined;
    if (!type) {
      throw new FilesError("unknown_record_type", `There is no record type named "${name}".`);
    }
    return type;
  }

  /** What a record type's checks are asked about the caller and a record. */
  async function recordAccess(actor: FilesActor, recordId: string): Promise<RecordAccess> {
    const organizationId = actor.activeOrganizationId;
    return {
      userId: actor.userId,
      // Only an Active organization the caller is a member of reaches the
      // checks, so a Derived project never has to verify membership itself.
      activeOrganizationId:
        organizationId && (await isMember(actor.userId, organizationId)) ? organizationId : null,
      recordId,
    };
  }

  async function requireRecordAccess(
    check: "canChange" | "canRead",
    actor: FilesActor,
    record: RecordRef,
  ): Promise<void> {
    const allowed = await recordType(record.type)[check](await recordAccess(actor, record.id));
    if (!allowed) {
      throw new FilesError(
        "record_access_denied",
        check === "canChange"
          ? "You may not change this record's files."
          : "You may not read this record's files.",
      );
    }
  }

  /**
   * May `viewer` read a Private File? Its Uploader while it is pending; once
   * attached, whoever the read check of one of its records allows, members
   * of the File owner or not.
   */
  async function mayRead(file: FileRecord, viewer: FilesActor): Promise<boolean> {
    if (file.state === "pending") {
      return file.uploaderId === viewer.userId;
    }
    const records = declaration.records ?? {};
    for (const attachment of await registry.findFileAttachments(file.id)) {
      const type = Object.hasOwn(records, attachment.recordType)
        ? records[attachment.recordType]
        : undefined;
      if (type && (await type.canRead(await recordAccess(viewer, attachment.recordId)))) {
        return true;
      }
    }
    return false;
  }

  function checkSlot(slot: string): void {
    if (!SLOT_PATTERN.test(slot)) {
      throw new FilesError(
        "invalid_slot",
        "A slot name is lowercase letters, digits, - or _, up to 64 characters.",
      );
    }
  }

  /**
   * The owner of the caller's current context for a record type: their
   * Active organization (as a member) or themselves. `null` when there is
   * none, which no File's owner matches.
   */
  async function contextOwner(
    type: Pick<RecordTypeDeclaration, "owner">,
    actor: FilesActor,
  ): Promise<FileOwner | null> {
    if (type.owner === "user") {
      return { type: "user", id: actor.userId };
    }
    const organizationId = actor.activeOrganizationId;
    if (!(organizationId && (await isMember(actor.userId, organizationId)))) {
      return null;
    }
    return { type: "organization", id: organizationId };
  }

  /** Remove an Attachment, trashing its File when it was the File's last. */
  async function removeAttachment(
    locked: LockedFiles,
    attachment: AttachmentRecord,
    at: Date,
  ): Promise<void> {
    await locked.setAttachmentRemovedAt(attachment.id, at);
    const remaining = await locked.liveAttachments({ fileId: attachment.fileId });
    if (remaining.length === 0) {
      await locked.updateFile(attachment.fileId, {
        state: "trashed",
        trashedAt: at,
        trashedBy: "owner",
      });
    }
  }

  /**
   * Whether the caller acts for the File's owner in restoring or purging it:
   * an Organization admin for an organization's Files, the user for their own.
   */
  async function actsForOwner(actor: FilesActor, file: FileRecord): Promise<boolean> {
    return file.ownerType === "user"
      ? file.ownerId === actor.userId
      : await isOrganizationAdmin(actor.userId, file.ownerId);
  }

  /** A Pending File: its Uploader, still inside its owner, or an Organization admin. */
  async function mayTrashPending(actor: FilesActor, file: FileRecord): Promise<boolean> {
    if (file.uploaderId === actor.userId) {
      return file.ownerType === "user"
        ? file.ownerId === actor.userId
        : await isMember(actor.userId, file.ownerId);
    }
    return file.ownerType === "organization" && (await actsForOwner(actor, file));
  }

  /**
   * The caller's Active organization, when they are its Organization admin:
   * the only organization whose Files they may manage by Uploader.
   */
  async function adminOrganization(actor: FilesActor): Promise<string> {
    const organizationId = actor.activeOrganizationId;
    if (!organizationId) {
      throw new FilesError(
        "organization_required",
        "Choose an organization first: its files are listed by who uploaded them.",
      );
    }
    if (!(await isOrganizationAdmin(actor.userId, organizationId))) {
      throw new FilesError(
        "organization_admin_required",
        "Only an organization admin can manage its files by who uploaded them.",
      );
    }
    return organizationId;
  }

  /** Delete a locked File's bytes, then its row: a failed delete leaves the row to retry. */
  async function removeFile(locked: LockedFiles, file: FileRecord): Promise<void> {
    const instance = storage(file.storageLocation);
    if (await instance.adapter.exists(file.key)) {
      await instance.adapter.delete(file.key);
    }
    await locked.deleteFile(file.id);
  }

  async function signLink(instance: StorageInstance, upload: UploadRecord): Promise<UploadLink> {
    if (!instance.directUpload) {
      return {
        method: "PUT",
        url: relayUrl(upload.id),
        headers: { "Content-Type": upload.contentType },
      };
    }
    return await instance.adapter.signedUploadUrl(stagingKey(upload.id), {
      expiresIn: UPLOAD_LINK_TTL_SECONDS,
      contentType: upload.contentType,
      maxSize: upload.size,
      minSize: 0,
    });
  }

  async function stagedInfo(instance: StorageInstance, key: string) {
    try {
      return await instance.adapter.head(key);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "NotFound") {
        return null;
      }
      throw error;
    }
  }

  /** An upload still accepting bytes or completion until `deadline`. */
  function requireInFlight(
    upload: UploadRecord | null,
    deadline: Date | null | undefined,
  ): UploadRecord {
    if (!upload) {
      throw new FilesError("upload_not_found", "This upload does not exist.");
    }
    if (upload.status !== "uploading") {
      throw new FilesError("upload_already_completed", "This upload is already finished.");
    }
    if (deadline && now() > deadline) {
      throw new FilesError("upload_expired", "This upload expired. Upload the file again.");
    }
    return upload;
  }

  function ownerKey(owner: FileOwner) {
    return { ownerType: owner.type, ownerId: owner.id };
  }

  function toOverage(record: OverageRecord): StorageOverage {
    return {
      owner: { type: record.ownerType, id: record.ownerId },
      startedAt: record.startedAt,
      readOnlyAt: record.readOnlyAt,
      trashAt: record.trashAt,
      consumesAllowance: record.consumesAllowance,
      phase: now() >= record.readOnlyAt ? "read_only" : "grace",
    };
  }

  /**
   * The grace left in the owner's allowance: 30 days per rolling 12 months,
   * less the grace each earlier overage that drew from it actually used.
   */
  async function graceLeftMs(locked: LockedOwner, at: Date): Promise<number> {
    const windowStart = new Date(at.getTime() - ALLOWANCE_WINDOW_MS);
    let used = 0;
    for (const past of await locked.overagesWithGraceAfter(windowStart)) {
      if (!past.consumesAllowance) {
        continue;
      }
      const from = Math.max(past.startedAt.getTime(), windowStart.getTime());
      const to = Math.min((past.endedAt ?? at).getTime(), past.readOnlyAt.getTime());
      used += Math.max(0, to - from);
    }
    return Math.max(0, GRACE_ALLOWANCE_DAYS * DAY_MS - used);
  }

  type Recalculation = { overage: OverageRecord | null; ended: boolean };

  /** Under the owner's lock: start, keep or end its overage. */
  async function recalculate(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<Recalculation> {
    // Read before the lock: a tier's grace days come from outside the registry.
    const tierGraceMs = Math.max(0, await graceDays(owner)) * DAY_MS;
    return await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      const active = await locked.activeOverage();
      const over = quota !== null && (await locked.countedBytes()) > quota;
      const at = now();
      if (!over) {
        if (active) {
          await locked.updateOverage(active.id, { endedAt: at });
        }
        return { overage: null, ended: active !== null };
      }
      if (active) {
        return { overage: active, ended: false };
      }
      // A catalog edit is Beztack's doing: its grace does not use the allowance.
      const consumesAllowance = cause !== "catalog_edit";
      const graceMs = consumesAllowance
        ? Math.min(tierGraceMs, await graceLeftMs(locked, at))
        : tierGraceMs;
      const overage: OverageRecord = {
        id: newId(),
        ownerType: owner.type,
        ownerId: owner.id,
        startedAt: at,
        readOnlyAt: new Date(at.getTime() + graceMs),
        trashAt: new Date(at.getTime() + TRASH_AFTER_DAYS * DAY_MS),
        consumesAllowance,
        endedAt: null,
        notices: {},
      };
      await locked.addOverage(overage);
      return { overage, ended: false };
    });
  }

  /** The notices due at `at` not yet claimed, and the overtaken ones to claim unsent. */
  function dueNotices(overage: OverageRecord, at: Date) {
    const send: OverageNoticeKind[] = [];
    const skip: OverageNoticeKind[] = [];
    const time = at.getTime();
    if (!overage.notices.started) {
      send.push("started");
    }
    const graceEndsAt = overage.readOnlyAt.getTime();
    const noticeLead = GRACE_ENDING_NOTICE_DAYS * DAY_MS;
    // A grace period this short is announced by the start notice alone.
    if (
      !overage.notices.grace_ending &&
      graceEndsAt - overage.startedAt.getTime() > noticeLead &&
      time >= graceEndsAt - noticeLead &&
      time < graceEndsAt
    ) {
      send.push("grace_ending");
    }
    const due = TRASH_NOTICES.filter(
      ({ kind, days }) =>
        !overage.notices[kind] && time >= overage.trashAt.getTime() - days * DAY_MS,
    );
    const latest = due.at(-1);
    if (latest) {
      // A job that missed days sends only the most urgent one.
      send.push(latest.kind);
      skip.push(...due.slice(0, -1).map(({ kind }) => kind));
    }
    return { send, skip };
  }

  /**
   * Send the overage's due notices, each once: claimed under the owner's
   * lock first, and released again if sending fails, so a later step retries.
   */
  async function deliverNotices(owner: FileOwner, quota: number): Promise<number> {
    const claimed = await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      const overage = await locked.activeOverage();
      if (!overage) {
        return null;
      }
      const at = now();
      const { send, skip } = dueNotices(overage, at);
      if (send.length === 0 && skip.length === 0) {
        return null;
      }
      const notices = { ...overage.notices };
      for (const kind of [...skip, ...send]) {
        notices[kind] = at;
      }
      await locked.updateOverage(overage.id, { notices });
      return { overage: { ...overage, notices }, send, usedBytes: await locked.countedBytes() };
    });
    if (!claimed) {
      return 0;
    }
    let sent = 0;
    for (const kind of claimed.send) {
      try {
        await notifyOwner({
          kind,
          overage: toOverage(claimed.overage),
          usedBytes: claimed.usedBytes,
          quotaBytes: quota,
        });
        sent += 1;
      } catch (error) {
        await registry.withLockedOwner(ownerKey(owner), async (locked) => {
          const overage = await locked.activeOverage();
          if (overage) {
            const notices = { ...overage.notices };
            delete notices[kind];
            await locked.updateOverage(overage.id, { notices });
          }
        });
        throw error;
      }
    }
    return sent;
  }

  /** Recalculate against the quota, then send the notices that made due. */
  async function recalculateAndNotify(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<Recalculation & { notices: number }> {
    const result = await recalculate(owner, quota, cause);
    const notices = result.overage && quota !== null ? await deliverNotices(owner, quota) : 0;
    return { ...result, notices };
  }

  /** The owner's quota when no signed-in user asks: a job or a billing event. */
  async function ownerQuota(owner: FileOwner): Promise<number | null> {
    return await storageQuota({ owner, actorUserId: null });
  }

  /** Refuse a change to the owner's Files while its overage makes them read-only. */
  async function requireWritable(owner: FileOwner): Promise<void> {
    const overage = await registry.findActiveOverage(ownerKey(owner));
    if (overage && now() >= overage.readOnlyAt) {
      throw new FilesError(
        "storage_read_only",
        "These files are read-only because storage is over its quota. Delete files or upgrade to change them again.",
      );
    }
  }

  /**
   * Day 180: trash the owner's newest Files until it is back under its
   * quota. They stop counting and keep their Attachments, so restoring one
   * puts it back where it was.
   */
  async function trashNewest(owner: FileOwner, quota: number): Promise<number> {
    return await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      let usedBytes = await locked.countedBytes();
      let trashed = 0;
      const at = now();
      for (const candidate of await locked.countedFilesNewestFirst()) {
        if (usedBytes <= quota) {
          break;
        }
        const file = await locked.lockFile(candidate.id);
        if (!file || file.trashedBy === "beztack") {
          continue;
        }
        // An owner-trashed File keeps its time, so restoring it still finds
        // the Attachments removed then.
        await locked.updateFile(file.id, {
          state: "trashed",
          trashedAt: file.state === "trashed" ? file.trashedAt : at,
          trashedBy: "beztack",
        });
        usedBytes -= file.size;
        trashed += 1;
      }
      return trashed;
    });
  }

  const files: Files = {
    async requestUpload({ actor, kind: kindName, size, type }) {
      const kind = fileKind(kindName);
      const owner = await resolveOwner(kind, actor);
      checkSizeAndType(kind, size, type);

      const at = now();
      const upload: UploadRecord = {
        id: newId(),
        ownerType: owner.type,
        ownerId: owner.id,
        uploaderId: actor.userId,
        kind: kindName,
        storageLocation: kind.storage,
        size,
        contentType: baseType(type),
        expiresAt: new Date(at.getTime() + UPLOAD_LINK_TTL_SECONDS * 1000),
        status: "uploading",
      };
      const cap = kind.pendingCap ?? DEFAULT_PENDING_FILE_CAP;
      const [quota, allowance] = await Promise.all([
        storageQuota({ owner, actorUserId: actor.userId }),
        owner.type === "organization"
          ? storageAllowance({ organizationId: owner.id, userId: actor.userId })
          : null,
      ]);
      // Uploads stop for the whole overage. The quota just read may have
      // risen, so the overage is checked again first.
      if (
        (await registry.findActiveOverage(ownerKey(owner))) &&
        (await recalculateAndNotify(owner, quota, "entitlements")).overage
      ) {
        throw new FilesError(
          "storage_overage",
          "Storage is over its quota, so uploads are paused. Delete files or upgrade to upload again.",
        );
      }
      const refusal = await registry.reserveUpload(
        { upload, inFlightSince: new Date(at.getTime() - COMPLETION_GRACE_MS) },
        (usage) => {
          if (usage.pendingOfKind >= cap) {
            return new FilesError(
              "pending_file_cap_reached",
              `There are already ${cap} ${kind.label.toLowerCase()} waiting to be used. Use or remove some before uploading more.`,
            );
          }
          const fileCap = kind.fileCap ?? DEFAULT_FILE_CAP;
          if (usage.filesOfKind >= fileCap) {
            return new FilesError(
              "file_count_cap_reached",
              `There are already ${fileCap} ${kind.label.toLowerCase()}, the most one owner may keep. Remove some before uploading more.`,
            );
          }
          if (quota !== null && usage.storedBytes + size > quota) {
            const left = Math.max(0, quota - usage.storedBytes);
            return new FilesError(
              "storage_quota_reached",
              `There are ${formatBytes(left)} of storage left; this file is ${formatBytes(size)}. Free up space or upgrade to upload it.`,
            );
          }
          if (allowance !== null && usage.uploaderBytes + size > allowance) {
            return new FilesError(
              "storage_allowance_reached",
              `You have used ${formatBytes(usage.uploaderBytes)} of your storage allowance of ${formatBytes(allowance)} in this organization; this file is ${formatBytes(size)}.`,
            );
          }
          return null;
        },
      );
      if (refusal) {
        throw refusal;
      }

      return {
        uploadId: upload.id,
        expiresAt: upload.expiresAt,
        link: await signLink(storage(kind.storage), upload),
      };
    },

    async writeStagedUpload({ uploadId, size, type, readBody }) {
      // Every check runs before the body is read, so a caller cannot make
      // the API buffer bytes it will refuse.
      const upload = await registry.findUpload(uploadId);
      if (upload && storage(upload.storageLocation).directUpload) {
        throw new FilesError("upload_not_relayed", "This upload does not go through Beztack.");
      }
      const inFlight = requireInFlight(upload, upload?.expiresAt);
      const instance = storage(inFlight.storageLocation);
      const mismatch = () =>
        new FilesError(
          "staged_upload_mismatch",
          `This upload expects ${formatBytes(inFlight.size)} of ${inFlight.contentType}.`,
        );
      if (baseType(type) !== inFlight.contentType || size !== inFlight.size) {
        throw mismatch();
      }
      const key = stagingKey(uploadId);
      if (await instance.adapter.exists(key)) {
        throw new FilesError("upload_already_sent", "This upload was already sent.");
      }
      const body = await readBody();
      if (body.byteLength !== inFlight.size) {
        throw mismatch();
      }
      await instance.adapter.upload(key, body, {
        contentType: inFlight.contentType,
      });
    },

    async completeUpload({ actor, uploadId }) {
      const outcome = await registry.settleUpload<FileRecord | FilesError>(
        uploadId,
        async (row) => {
          // Someone else's upload is reported as missing, not as forbidden.
          const mine = row?.uploaderId === actor.userId ? row : null;
          const upload = requireInFlight(
            mine,
            mine && new Date(mine.expiresAt.getTime() + COMPLETION_GRACE_MS),
          );

          const instance = storage(upload.storageLocation);
          // Uploads stop at once when an overage starts, even ones in flight.
          if (await registry.findActiveOverage(upload)) {
            if (await instance.adapter.exists(stagingKey(upload.id))) {
              await instance.adapter.delete(stagingKey(upload.id));
            }
            return {
              decision: { status: "refused" as const },
              result: new FilesError(
                "storage_overage",
                "Storage is over its quota, so uploads are paused. Delete files or upgrade to upload again.",
              ),
            };
          }
          const info = await stagedInfo(instance, stagingKey(upload.id));
          if (!info) {
            throw new FilesError(
              "staged_upload_missing",
              "The file has not arrived yet. Send it before finishing the upload.",
            );
          }
          if (info.size !== upload.size || baseType(info.contentType) !== upload.contentType) {
            await instance.adapter.delete(stagingKey(upload.id));
            return {
              decision: { status: "refused" as const },
              result: new FilesError(
                "staged_upload_mismatch",
                `The file that arrived is not the one declared: expected ${formatBytes(upload.size)} of ${upload.contentType}.`,
              ),
            };
          }

          const fileId = newId();
          const owner: FileOwner = { type: upload.ownerType, id: upload.ownerId };
          const key = `${ownerPrefix(owner)}/${upload.kind}/${fileId}`;
          const kind = declaration.kinds[upload.kind];
          const stored = {
            size: upload.size,
            contentType: upload.contentType,
            hash: null as string | null,
          };
          if (kind && inspects(kind)) {
            const staged = await instance.adapter.download(stagingKey(upload.id));
            const inspection = await inspect(
              new Uint8Array(await staged.arrayBuffer()),
              upload.contentType,
            );
            if (inspection.outcome === "refused") {
              await instance.adapter.delete(stagingKey(upload.id));
              return {
                decision: { status: "refused" as const },
                result: new FilesError(
                  "content_mismatch",
                  `This file is not really ${upload.contentType}: its content is ${inspection.detectedType ?? "of an unknown type"}.`,
                ),
              };
            }
            const { bytes, type } = inspection.file;
            await instance.adapter.upload(key, bytes, {
              contentType: type,
              ...(instance.adapter.capabilities?.cacheControl
                ? { cacheControl: `max-age=${FILE_CACHE_MAX_AGE_SECONDS}` }
                : {}),
            });
            stored.size = bytes.byteLength;
            stored.contentType = type;
            stored.hash = inspection.file.hash;
          } else if (instance.copy) {
            await instance.copy(stagingKey(upload.id), key, { contentType: upload.contentType });
          } else {
            await instance.adapter.copy(stagingKey(upload.id), key);
          }
          await instance.adapter.delete(stagingKey(upload.id));

          const grew = stored.size > upload.size;
          const file: FileRecord = {
            id: fileId,
            uploadId: upload.id,
            ownerType: upload.ownerType,
            ownerId: upload.ownerId,
            uploaderId: upload.uploaderId,
            kind: upload.kind,
            storageLocation: upload.storageLocation,
            key,
            size: stored.size,
            contentType: stored.contentType,
            hash: stored.hash,
            state: "pending",
            createdAt: now(),
            trashedAt: null,
            trashedBy: null,
            pendingSince: now(),
          };
          // The reservation held the declared size. A re-encoded image that
          // grew must still fit, or uploads could start an overage (ADR 0010).
          const quota = grew ? await storageQuota({ owner, actorUserId: actor.userId }) : null;
          const quotaCheck =
            quota === null
              ? undefined
              : {
                  inFlightSince: new Date(now().getTime() - COMPLETION_GRACE_MS),
                  refusal: async ({ storedBytes }: { storedBytes: number }) => {
                    if (storedBytes + file.size <= quota) {
                      return null;
                    }
                    await instance.adapter.delete(key);
                    return new FilesError(
                      "storage_quota_reached",
                      `There are ${formatBytes(Math.max(0, quota - storedBytes))} of storage left; this file is ${formatBytes(file.size)} once stored. Free up space or upgrade to upload it.`,
                    );
                  },
                };
          return {
            decision: { status: "completed" as const, file, quotaCheck },
            result: file as FileRecord | FilesError,
          };
        },
      );

      if (outcome instanceof FilesError) {
        throw outcome;
      }
      return toSummary(outcome);
    },

    async attach({ actor, fileId, record, slot, replace = false }) {
      checkSlot(slot);
      await requireRecordAccess("canChange", actor, record);
      const owner = await contextOwner(recordType(record.type), actor);

      return await registry.withLockedFiles(async (locked) => {
        const file = await locked.lockFile(fileId);
        if (!file || (file.state !== "pending" && file.state !== "attached")) {
          throw new FilesError("file_not_found", "This file is not available.");
        }
        if (!(owner && file.ownerType === owner.type && file.ownerId === owner.id)) {
          throw new FilesError(
            "file_owner_mismatch",
            "This file belongs to another organization or user.",
          );
        }
        await requireWritable(owner);

        const at = now();
        const target = { recordType: record.type, recordId: record.id, slot };
        const inSlot = await locked.liveAttachments(target);
        if (!inSlot.some((attachment) => attachment.fileId === fileId)) {
          await locked.addAttachment({
            id: newId(),
            fileId,
            ...target,
            createdAt: at,
            removedAt: null,
          });
        }
        if (file.state === "pending") {
          await locked.updateFile(fileId, { state: "attached", trashedAt: null, trashedBy: null });
        }
        if (replace) {
          for (const other of inSlot.filter((attachment) => attachment.fileId !== fileId)) {
            await locked.lockFile(other.fileId);
            await removeAttachment(locked, other, at);
          }
        }
        return toSummary({ ...file, state: "attached" });
      });
    },

    async detach({ actor, fileId, record, slot }) {
      await requireRecordAccess("canChange", actor, record);

      return await registry.withLockedFiles(async (locked) => {
        const file = await locked.lockFile(fileId);
        const attachment = file
          ? (
              await locked.liveAttachments({ recordType: record.type, recordId: record.id, slot })
            ).find((candidate) => candidate.fileId === fileId)
          : undefined;
        if (!(file && attachment)) {
          throw new FilesError("attachment_not_found", "This record has no such attachment.");
        }
        // Allowed while read-only: removing the last Attachment trashes the
        // File, and read-only Files can still be trashed (ADR 0010).
        const at = now();
        await removeAttachment(locked, attachment, at);
        return toSummary((await locked.lockFile(fileId)) ?? file);
      });
    },

    async attachments({ actor, record }) {
      await requireRecordAccess("canRead", actor, record);
      const rows = await registry.findAttachments({ recordType: record.type, recordId: record.id });
      return rows.map(({ attachment, file }) => ({ slot: attachment.slot, file: toSummary(file) }));
    },

    async trash({ actor, fileId }) {
      return await registry.withLockedFiles(async (locked) => {
        const file = await locked.lockFile(fileId);
        if (!file || (file.state !== "pending" && file.state !== "attached")) {
          throw new FilesError("file_not_found", "This file is not available.");
        }
        const at = now();
        if (file.state === "pending") {
          if (!(await mayTrashPending(actor, file))) {
            throw new FilesError("trash_not_allowed", "You may not move this file to the trash.");
          }
        } else {
          // Trashing stays inside the File owner, whatever the records allow.
          const owner = await contextOwner({ owner: file.ownerType }, actor);
          if (!(owner && owner.id === file.ownerId)) {
            throw new FilesError(
              "file_owner_mismatch",
              "This file belongs to another organization or user.",
            );
          }
          const attachments = await locked.liveAttachments({ fileId });
          for (const attachment of attachments) {
            await requireRecordAccess("canChange", actor, {
              type: attachment.recordType,
              id: attachment.recordId,
            });
          }
          // Removed at the moment of trashing, so restoring puts back exactly these.
          for (const attachment of attachments) {
            await locked.setAttachmentRemovedAt(attachment.id, at);
          }
        }
        await locked.updateFile(fileId, { state: "trashed", trashedAt: at, trashedBy: "owner" });
        return toSummary({ ...file, state: "trashed", trashedAt: at, trashedBy: "owner" });
      });
    },

    async restore({ actor, fileId }) {
      const found = await registry.findFile(fileId);
      if (!found) {
        throw new FilesError("file_not_found", "There is no such file in the trash.");
      }
      const owner: FileOwner = { type: found.ownerType, id: found.ownerId };
      // Read only for Files Beztack trashed: they need room to come back.
      const quota =
        found.trashedBy === "beztack"
          ? await storageQuota({ owner, actorUserId: actor.userId })
          : null;
      return await registry.withLockedOwner(ownerKey(owner), async (locked) => {
        const file = await locked.lockFile(fileId);
        if (!file || file.state !== "trashed" || !file.trashedAt) {
          throw new FilesError("file_not_found", "There is no such file in the trash.");
        }
        if (!(await actsForOwner(actor, file))) {
          throw new FilesError(
            "restore_not_allowed",
            "Only an organization admin can restore its files.",
          );
        }
        await requireWritable(owner);
        if (file.trashedBy === "beztack" && quota !== null) {
          const usedBytes = await locked.countedBytes();
          if (usedBytes + file.size > quota) {
            throw new FilesError(
              "storage_quota_reached",
              `There are ${formatBytes(Math.max(0, quota - usedBytes))} of storage left; this file is ${formatBytes(file.size)}. Free up space or upgrade to restore it.`,
            );
          }
        }
        const removed = await locked.attachmentsRemovedAt(fileId, file.trashedAt);
        for (const attachment of removed) {
          await locked.setAttachmentRemovedAt(attachment.id, null);
        }
        // Files Beztack trashed kept their Attachments live.
        const live = await locked.liveAttachments({ fileId });
        const state = live.length > 0 ? "attached" : "pending";
        // Back to pending, it gets a new 24 hours before it is an Orphaned File.
        await locked.updateFile(fileId, {
          state,
          trashedAt: null,
          trashedBy: null,
          ...(state === "pending" ? { pendingSince: now() } : {}),
        });
        return toSummary({ ...file, state, trashedAt: null, trashedBy: null });
      });
    },

    async purge({ actor, fileId, confirm }) {
      if (confirm !== true) {
        throw new FilesError(
          "purge_confirmation_required",
          "Confirm that you want to delete this file for good: it cannot be undone.",
        );
      }
      const purged = await registry.withLockedFiles(async (locked) => {
        const file = await locked.lockFile(fileId);
        if (!file || file.state !== "trashed") {
          throw new FilesError("file_not_found", "There is no such file in the trash.");
        }
        if (!(await actsForOwner(actor, file))) {
          throw new FilesError(
            "purge_not_allowed",
            "Only an organization admin can delete its files for good.",
          );
        }
        await removeFile(locked, file);
        return file;
      });
      // Purging is how an owner gets back under its quota: the overage ends at once.
      const owner: FileOwner = { type: purged.ownerType, id: purged.ownerId };
      if (await registry.findActiveOverage(ownerKey(owner))) {
        await recalculate(
          owner,
          await storageQuota({ owner, actorUserId: actor.userId }),
          "entitlements",
        );
      }
    },

    async uploaders({ actor, formerMembers = false }) {
      const organizationId = await adminOrganization(actor);
      const usage = await registry.sumStoredBytesByUploader({
        ownerType: "organization",
        ownerId: organizationId,
      });
      const listed = await Promise.all(
        usage.map(async (row) => ({
          uploaderId: row.uploaderId,
          formerMember: !(await isMember(row.uploaderId, organizationId)),
          fileCount: row.fileCount,
          totalSize: row.totalSize,
        })),
      );
      return listed
        .filter((row) => !formerMembers || row.formerMember)
        .sort((a, b) => b.totalSize - a.totalSize || a.uploaderId.localeCompare(b.uploaderId));
    },

    async uploaderFiles({ actor, uploaderId }) {
      const organizationId = await adminOrganization(actor);
      const rows = await registry.findUploaderFiles({
        ownerType: "organization",
        ownerId: organizationId,
        uploaderId,
      });
      return {
        uploaderId,
        formerMember: !(await isMember(uploaderId, organizationId)),
        fileCount: rows.length,
        totalSize: rows.reduce((total, file) => total + file.size, 0),
        files: rows.map(toSummary),
      };
    },

    async trashUploaderFiles({ actor, uploaderId }) {
      const organizationId = await adminOrganization(actor);
      const outcome: UploaderTrash = { trashedFiles: 0, refused: [] };
      const rows = await registry.findUploaderFiles({
        ownerType: "organization",
        ownerId: organizationId,
        uploaderId,
      });
      for (const file of rows) {
        if (file.state !== "pending" && file.state !== "attached") {
          continue;
        }
        try {
          await files.trash({ actor, fileId: file.id });
          outcome.trashedFiles += 1;
        } catch (error) {
          if (!(error instanceof FilesError)) {
            throw error;
          }
          // Trashed or purged by someone else meanwhile: nothing left to do.
          if (error.code !== "file_not_found") {
            outcome.refused.push({ fileId: file.id, code: error.code, message: error.message });
          }
        }
      }
      return outcome;
    },

    async purgeUploaderFiles({ actor, uploaderId, confirm }) {
      if (confirm !== true) {
        throw new FilesError(
          "purge_confirmation_required",
          "Confirm that you want to delete these files for good: it cannot be undone.",
        );
      }
      const organizationId = await adminOrganization(actor);
      const outcome: UploaderPurge = { purgedFiles: 0, freedSize: 0 };
      const rows = await registry.findUploaderFiles({
        ownerType: "organization",
        ownerId: organizationId,
        uploaderId,
      });
      for (const file of rows) {
        if (file.state !== "trashed") {
          continue;
        }
        try {
          await files.purge({ actor, fileId: file.id, confirm: true });
          outcome.purgedFiles += 1;
          outcome.freedSize += file.size;
        } catch (error) {
          // Restored or purged meanwhile: it is not in the trash any more.
          if (!(error instanceof FilesError && error.code === "file_not_found")) {
            throw error;
          }
        }
      }
      return outcome;
    },

    async organizationDeleted(organizationId) {
      const trashedFiles = await registry.trashOwnerFiles(
        { ownerType: "organization", ownerId: organizationId },
        now(),
      );
      return { trashedFiles };
    },

    async userDeleted(userId) {
      const trashedFiles = await registry.trashOwnerFiles(
        { ownerType: "user", ownerId: userId },
        now(),
      );
      const pseudonyms = await registry.replaceUploader(userId, nextPseudonym);
      return { trashedFiles, pseudonyms };
    },

    async resolveLink(fileId, { viewer, signed } = {}) {
      // Every refusal reads the same, so it never tells whether the File exists.
      const unavailable = () => new FilesError("file_not_found", "This file is not available.");
      const file = await registry.findFile(fileId);
      // Trashed Files answer "unavailable".
      if (!file || (file.state !== "pending" && file.state !== "attached")) {
        throw unavailable();
      }
      const instance = storage(file.storageLocation);
      // Read-only ends free public serving (ADR 0010); Private Files stay
      // readable by whoever their records allow.
      if (instance.visibility === "public") {
        const overage = await registry.findActiveOverage(file);
        if (overage && now() >= overage.readOnlyAt) {
          return { type: "placeholder" } satisfies FileLink;
        }
      }
      const stream = async (): Promise<FileLink> => ({
        type: "stream",
        body: (await instance.adapter.download(file.key)).stream(),
        contentType: file.contentType,
        size: file.size,
        visibility: instance.visibility,
      });

      if (instance.visibility === "public") {
        if (instance.serve === "redirect") {
          return { type: "redirect", url: await instance.adapter.url(file.key) };
        }
        return await stream();
      }

      const { signing } = instance;
      if (signed) {
        // A link Beztack signed: the signature stands for the read check.
        const expiresAt = Number(signed.expires);
        const valid =
          signing !== "adapter" &&
          Number.isSafeInteger(expiresAt) &&
          now().getTime() <= expiresAt &&
          signing.verify(file.key, expiresAt, signed.signature);
        if (!valid) {
          throw unavailable();
        }
        return await stream();
      }

      const reader = (await viewer?.()) ?? null;
      if (!(reader && (await mayRead(file, reader)))) {
        throw unavailable();
      }
      const expiresAt = new Date(now().getTime() + PRIVATE_LINK_TTL_SECONDS * 1000);
      if (signing === "adapter") {
        const url = await instance.adapter.url(file.key, { expiresIn: PRIVATE_LINK_TTL_SECONDS });
        return { type: "signed", url, expiresAt };
      }
      const query = new URLSearchParams({
        expires: String(expiresAt.getTime()),
        signature: signing.sign(file.key, expiresAt.getTime()),
      });
      return { type: "signed", url: `${filePath(file.id)}?${query}`, expiresAt };
    },

    async storageUsed(owner) {
      return await registry.sumStoredBytes({ ownerType: owner.type, ownerId: owner.id });
    },

    async sweepStaging() {
      // An upload can complete until its link expires plus the grace; only
      // after that is its Staged upload abandoned.
      const deadline = new Date(now().getTime() - COMPLETION_GRACE_MS);
      const sweep: StagingSweep = { deletedObjects: 0, removedUploads: 0 };

      for (const name of Object.keys(declaration.storage)) {
        const instance = storage(name);
        const abandoned: string[] = [];
        for await (const object of listKeys(instance, STAGING_PREFIX)) {
          const upload = await registry.findUpload(object.key.slice(STAGING_PREFIX.length));
          const live = upload?.status === "uploading" && upload.expiresAt >= deadline;
          if (!live) {
            abandoned.push(object.key);
          }
        }
        // Deleted after the walk, so deleting never shifts the adapter's pages.
        for (const key of abandoned) {
          await instance.adapter.delete(key);
        }
        sweep.deletedObjects += abandoned.length;
      }

      // Rows go after their objects: a failed delete leaves the row, and the
      // next sweep retries it.
      sweep.removedUploads = await registry.removeExpiredUploads(deadline);
      return sweep;
    },

    async purgeExpiredTrash() {
      const before = new Date(now().getTime() - trashRetentionMs);
      let purgedFiles = 0;
      for (const fileId of await registry.findFileIds({ state: "trashed", before })) {
        // Each File in its own transaction, checked again under its lock: a
        // File restored meanwhile is kept.
        purgedFiles += await registry.withLockedFiles(async (locked) => {
          const file = await locked.lockFile(fileId);
          if (!(file?.state === "trashed" && file.trashedAt && file.trashedAt < before)) {
            return 0;
          }
          await removeFile(locked, file);
          return 1;
        });
      }
      return { purgedFiles };
    },

    async removeOrphanedFiles() {
      const before = new Date(now().getTime() - ORPHAN_AFTER_MS);
      let removedFiles = 0;
      for (const fileId of await registry.findFileIds({ state: "pending", before })) {
        // Under the File's lock, and only if it is still pending: a File
        // being attached right now waits for the lock or is kept.
        removedFiles += await registry.withLockedFiles(async (locked) => {
          const file = await locked.lockFile(fileId);
          if (!(file?.state === "pending" && file.pendingSince && file.pendingSince < before)) {
            return 0;
          }
          await removeFile(locked, file);
          return 1;
        });
      }
      return { removedFiles };
    },

    async reconcile() {
      const report: Reconciliation = { deletedObjects: [], missingFiles: [] };
      const oldEnough = now().getTime() - RECONCILE_MIN_AGE_MS;

      for (const name of Object.keys(declaration.storage)) {
        const instance = storage(name);
        // Listed before the registry is read: a File recorded in between is
        // then known, never mistaken for an unknown object.
        const stored = new Map<string, number | undefined>();
        for (const prefix of OWNER_PREFIXES) {
          for await (const object of listKeys(instance, prefix)) {
            stored.set(object.key, object.lastModified);
          }
        }
        const registered = await registry.listFileKeys(name);
        const known = new Set(registered.map((file) => file.key));

        for (const file of registered) {
          if (!stored.has(file.key)) {
            report.missingFiles.push({ storageLocation: name, key: file.key, fileId: file.id });
          }
        }
        for (const [key, lastModified] of stored) {
          // An object with no time stamp cannot be proven old: it is kept.
          if (known.has(key) || lastModified === undefined || lastModified > oldEnough) {
            continue;
          }
          await instance.adapter.delete(key);
          report.deletedObjects.push({ storageLocation: name, key });
        }
      }

      if (report.missingFiles.length > 0) {
        const lines = report.missingFiles.map(
          (file) => `- File ${file.fileId}: ${file.storageLocation} ${file.key}`,
        );
        await notifyOperator({
          subject: `Files: ${report.missingFiles.length} File(s) missing their bytes`,
          text: [
            "Reconciliation found Files in the registry whose bytes storage does not have.",
            "Nothing was changed; resolve each one by hand.",
            "",
            ...lines,
          ].join("\n"),
        });
      }
      return report;
    },

    async checkStorageAlarm() {
      const totalBytes = await registry.totalStoredBytes();
      if (storageAlarmBytes === null) {
        return { totalBytes, thresholdBytes: null, notified: false };
      }
      const over = totalBytes > storageAlarmBytes;
      const changed = await registry.setStorageAlarm(over, now());
      if (!(over && changed)) {
        return { totalBytes, thresholdBytes: storageAlarmBytes, notified: false };
      }
      try {
        await notifyOperator({
          subject: "Files: storage passed its alarm threshold",
          text: `Files now store ${formatBytes(totalBytes)}, over the alarm threshold of ${formatBytes(storageAlarmBytes)}.`,
        });
      } catch (error) {
        // Lower the alarm again so the next check retries the notice.
        await registry.setStorageAlarm(false, now());
        throw error;
      }
      return { totalBytes, thresholdBytes: storageAlarmBytes, notified: true };
    },

    async recalculateOverage({ owner, cause = "entitlements" }) {
      // Billing events reach every owner: one storing nothing needs no quota.
      if (
        !(await registry.findActiveOverage(ownerKey(owner))) &&
        (await registry.sumStoredBytes(ownerKey(owner))) === 0
      ) {
        return null;
      }
      const { overage } = await recalculateAndNotify(owner, await ownerQuota(owner), cause);
      return overage ? toOverage(overage) : null;
    },

    async recalculateAllOverages({ cause }) {
      const result = { started: 0, ended: 0 };
      for (const key of await registry.findOwners()) {
        const owner: FileOwner = { type: key.ownerType, id: key.ownerId };
        const before = await registry.findActiveOverage(key);
        const after = await recalculateAndNotify(owner, await ownerQuota(owner), cause);
        result.started += !before && after.overage ? 1 : 0;
        result.ended += after.ended ? 1 : 0;
      }
      return result;
    },

    async storageOverage(owner) {
      const overage = await registry.findActiveOverage(ownerKey(owner));
      return overage ? toOverage(overage) : null;
    },

    async previewQuotaChange({ change }) {
      const owners =
        change.owners?.map(ownerKey) ??
        (await registry.findOwners()).map(({ ownerType, ownerId }) => ({ ownerType, ownerId }));
      const preview: QuotaChangePreview = { owners: [], excessBytes: 0 };
      for (const key of owners) {
        const usedBytes = await registry.sumStoredBytes(key);
        if (usedBytes === 0) {
          continue;
        }
        const owner: FileOwner = { type: key.ownerType, id: key.ownerId };
        const { before, after } = await storageQuotaChange({ owner, change });
        const excessBefore = before === null ? 0 : Math.max(0, usedBytes - before);
        if (after === null || usedBytes - after <= excessBefore) {
          continue;
        }
        const excessBytes = usedBytes - after;
        preview.owners.push({ owner, usedBytes, quotaBytes: after, excessBytes });
        preview.excessBytes += excessBytes;
      }
      return preview;
    },

    async stepOverages() {
      const step: OverageStep = { started: 0, ended: 0, notices: 0, trashedFiles: 0 };
      const failures: unknown[] = [];
      // Every owner storing Files, not only those in an overage: a Membership
      // that lapses on its date sends no billing event, and only this step
      // notices that its quota dropped.
      for (const key of await registry.findOwners()) {
        const owner: FileOwner = { type: key.ownerType, id: key.ownerId };
        // One owner failing never holds up the others.
        try {
          const quota = await ownerQuota(owner);
          const before = await registry.findActiveOverage(key);
          const result = await recalculateAndNotify(owner, quota, "entitlements");
          step.started += !before && result.overage ? 1 : 0;
          step.ended += result.ended ? 1 : 0;
          step.notices += result.notices;
          const overage = result.overage;
          const lastNotice = overage?.notices.trash_in_1_day;
          if (
            !(overage && quota !== null && lastNotice) ||
            now() < overage.trashAt ||
            now().getTime() - lastNotice.getTime() < LAST_NOTICE_LEAD_MS
          ) {
            continue;
          }
          step.trashedFiles += await trashNewest(owner, quota);
          const after = await recalculate(owner, quota, "entitlements");
          step.ended += after.ended ? 1 : 0;
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length > 0) {
        throw new AggregateError(failures, `Files: ${failures.length} overage step(s) failed`);
      }
      return step;
    },
  };

  return files;
}
