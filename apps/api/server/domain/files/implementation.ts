import { randomUUID } from "node:crypto";
import {
  type FileKindDeclaration,
  type FilesActor,
  type FileLink,
  type FileOwner,
  type Files,
  FilesError,
  type FilesDeclaration,
  type FileSummary,
  type RecordRef,
  type RecordTypeDeclaration,
  type StorageInstance,
  type UploadLink,
} from "./contract";
import type {
  AttachmentRecord,
  FileRecord,
  FileRegistry,
  LockedFiles,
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

export const DEFAULT_PENDING_FILE_CAP = 50;

const STAGING_PREFIX = "staging/";

function stagingKey(uploadId: string): string {
  return `${STAGING_PREFIX}${uploadId}`;
}

/** The File owner's prefix: only Beztack ever writes under it. */
function ownerPrefix(owner: FileOwner): string {
  return owner.type === "organization" ? `orgs/${owner.id}` : `users/${owner.id}`;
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
  now?: () => Date;
  newId?: () => string;
};

const refusingRegistry: FileRegistry = {
  reserveUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  findUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  settleUpload: () => Promise.reject(new Error("Files: no File registry configured")),
  findFile: () => Promise.reject(new Error("Files: no File registry configured")),
  withLockedFiles: () => Promise.reject(new Error("Files: no File registry configured")),
  findAttachments: () => Promise.reject(new Error("Files: no File registry configured")),
  sumStoredBytes: () => Promise.reject(new Error("Files: no File registry configured")),
};

function toSummary(file: FileRecord): FileSummary {
  return {
    id: file.id,
    kind: file.kind,
    owner: { type: file.ownerType, id: file.ownerId },
    uploaderId: file.uploaderId,
    size: file.size,
    type: file.contentType,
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
  const relayUrl = dependencies.relayUrl ?? ((uploadId) => `/api/files/uploads/${uploadId}`);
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

  async function requireRecordAccess(
    check: "canChange" | "canRead",
    actor: FilesActor,
    record: RecordRef,
  ): Promise<void> {
    const organizationId = actor.activeOrganizationId;
    const allowed = await recordType(record.type)[check]({
      userId: actor.userId,
      // Only an Active organization the caller is a member of reaches the
      // checks, so a Derived project never has to verify membership itself.
      activeOrganizationId:
        organizationId && (await isMember(actor.userId, organizationId)) ? organizationId : null,
      recordId: record.id,
    });
    if (!allowed) {
      throw new FilesError(
        "record_access_denied",
        check === "canChange"
          ? "You may not change this record's files."
          : "You may not read this record's files.",
      );
    }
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
    type: RecordTypeDeclaration,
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
      const reservation = await registry.reserveUpload({
        upload,
        cap,
        inFlightSince: new Date(at.getTime() - COMPLETION_GRACE_MS),
      });
      if (reservation === "cap_reached") {
        throw new FilesError(
          "pending_file_cap_reached",
          `There are already ${cap} ${kind.label.toLowerCase()} waiting to be used. Use or remove some before uploading more.`,
        );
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
          if (instance.copy) {
            await instance.copy(stagingKey(upload.id), key, { contentType: upload.contentType });
          } else {
            await instance.adapter.copy(stagingKey(upload.id), key);
          }
          await instance.adapter.delete(stagingKey(upload.id));

          const file: FileRecord = {
            id: fileId,
            uploadId: upload.id,
            ownerType: upload.ownerType,
            ownerId: upload.ownerId,
            uploaderId: upload.uploaderId,
            kind: upload.kind,
            storageLocation: upload.storageLocation,
            key,
            size: upload.size,
            contentType: upload.contentType,
            state: "pending",
            createdAt: now(),
            trashedAt: null,
            trashedBy: null,
          };
          return { decision: { status: "completed" as const, file }, result: file };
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

    async restore({ actor, fileId }) {
      return await registry.withLockedFiles(async (locked) => {
        const file = await locked.lockFile(fileId);
        if (!file || file.state !== "trashed" || !file.trashedAt) {
          throw new FilesError("file_not_found", "There is no such file in the trash.");
        }
        const allowed =
          file.ownerType === "user"
            ? file.ownerId === actor.userId
            : await isOrganizationAdmin(actor.userId, file.ownerId);
        if (!allowed) {
          throw new FilesError(
            "restore_not_allowed",
            "Only an organization admin can restore its files.",
          );
        }
        const removed = await locked.attachmentsRemovedAt(fileId, file.trashedAt);
        for (const attachment of removed) {
          await locked.setAttachmentRemovedAt(attachment.id, null);
        }
        const state = removed.length > 0 ? "attached" : "pending";
        await locked.updateFile(fileId, { state, trashedAt: null, trashedBy: null });
        return toSummary({ ...file, state, trashedAt: null, trashedBy: null });
      });
    },

    async resolveLink(fileId) {
      const file = await registry.findFile(fileId);
      const kind = file ? declaration.kinds[file.kind] : undefined;
      // Trashed Files answer "unavailable"; Private Files are not served yet.
      if (
        !(file && kind) ||
        kind.visibility !== "public" ||
        (file.state !== "pending" && file.state !== "attached")
      ) {
        throw new FilesError("file_not_found", "This file is not available.");
      }
      const instance = storage(file.storageLocation);
      if (instance.serve === "redirect") {
        return { type: "redirect", url: await instance.adapter.url(file.key) } satisfies FileLink;
      }
      const stored = await instance.adapter.download(file.key);
      return {
        type: "stream",
        body: stored.stream(),
        contentType: file.contentType,
        size: file.size,
      } satisfies FileLink;
    },

    async storageUsed(owner) {
      return await registry.sumStoredBytes({ ownerType: owner.type, ownerId: owner.id });
    },
  };

  return files;
}
