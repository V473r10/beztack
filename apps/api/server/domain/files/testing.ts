import { memoryPrivateStorage, memoryStorage } from "@beztack/files";
import sharp from "sharp";
import type {
  ContributionChange,
  FileKindDeclaration,
  FileOwner,
  FilesActor,
  FilesDeclaration,
  RecordTypeDeclaration,
  OperatorNotice,
  OverageNotice,
  StorageInstance,
  UploadLink,
} from "./contract";
import { createFiles } from "./implementation";
import { REENCODE_QUALITY } from "./internal/inspection";
import type {
  AttachmentRecord,
  FileRecord,
  FileRegistry,
  LockedFiles,
  LockedOwner,
  OverageRecord,
  OwnerKey,
  UploadRecord,
} from "./internal/registry";

const MB = 1024 * 1024;

/** The Template's example kinds, plus a user-owned one. */
export const TEST_FILE_KINDS: Record<string, FileKindDeclaration> = {
  "product-photo": {
    label: "Product photos",
    owner: "organization",
    visibility: "public",
    storage: "public",
    maxSize: 5 * MB,
    types: ["image/jpeg", "image/png", "image/webp"],
  },
  invoice: {
    label: "Invoices",
    owner: "organization",
    visibility: "private",
    storage: "private",
    maxSize: 5 * MB,
    types: ["application/pdf"],
  },
  avatar: {
    label: "Avatars",
    owner: "user",
    visibility: "public",
    storage: "public",
    maxSize: 1 * MB,
    types: ["image/jpeg", "image/png"],
  },
};

/**
 * A real image, small enough for tests. Encoded the way promotion re-encodes
 * it, so without `gps` its stored size is its uploaded size. `gps` writes
 * location metadata the way a phone camera does.
 */
export async function testImage(
  format: "jpeg" | "png",
  options: { gps?: boolean; width?: number; height?: number } = {},
): Promise<Uint8Array> {
  let image = sharp({
    create: {
      width: options.width ?? 16,
      height: options.height ?? 8,
      channels: 3,
      background: { r: 200, g: 40, b: 40 },
    },
  })[format](format === "jpeg" ? { quality: REENCODE_QUALITY } : {});
  if (options.gps) {
    image = image.withExif({
      IFD0: { Make: "TestPhone" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "34/1 54/1 0/1" },
    });
  }
  return new Uint8Array(await image.toBuffer());
}

/**
 * A noisy JPEG at a low quality: promotion's re-encoding at REENCODE_QUALITY
 * stores it bigger than it was uploaded.
 */
export async function roughTestPhoto(): Promise<Uint8Array> {
  const noise = { type: "gaussian" as const, mean: 128, sigma: 40 };
  return new Uint8Array(
    await sharp({ create: { width: 48, height: 48, channels: 3, background: "#808080", noise } })
      .jpeg({ quality: 5 })
      .toBuffer(),
  );
}

/** A record of the test record type: a product of one organization. */
export type TestRecord = {
  organizationId: string;
  /** Nobody may change a locked product, as if it were archived. */
  locked?: boolean;
  /** Anyone may change it, to show the File owner check still holds. */
  anyoneMayChange?: boolean;
  /** Users outside the organization who may read it, as in a customer portal. */
  readers?: string[];
};

/**
 * `test-product`, owned by organizations: members of the product's
 * organization, acting in it, may change and read it. The checks are the
 * Derived project's, not Beztack's.
 */
export function testRecordTypes(
  records: Record<string, TestRecord>,
): Record<string, RecordTypeDeclaration> {
  const product = (id: string) => (Object.hasOwn(records, id) ? records[id] : undefined);
  return {
    "test-product": {
      owner: "organization",
      canChange: ({ activeOrganizationId, recordId }) => {
        const record = product(recordId);
        if (!record || record.locked) {
          return false;
        }
        return record.anyoneMayChange === true || record.organizationId === activeOrganizationId;
      },
      canRead: ({ userId, activeOrganizationId, recordId }) => {
        const record = product(recordId);
        return (
          record !== undefined &&
          (record.organizationId === activeOrganizationId ||
            record.readers?.includes(userId) === true)
        );
      },
    },
  };
}

/** The File registry over plain arrays. Each call runs without yielding. */
export function createMemoryFileRegistry(): FileRegistry & {
  uploads: UploadRecord[];
  files: FileRecord[];
  attachments: AttachmentRecord[];
  overages: OverageRecord[];
} {
  const uploads: UploadRecord[] = [];
  const files: FileRecord[] = [];
  const attachments: AttachmentRecord[] = [];
  const overages: OverageRecord[] = [];
  const ownedBy = (owner: OwnerKey) => (row: OwnerKey) =>
    row.ownerType === owner.ownerType && row.ownerId === owner.ownerId;
  /** What a Storage quota counts: not purged, and not trashed by Beztack. */
  const counted = (file: FileRecord) => file.state !== "purged" && file.trashedBy !== "beztack";
  const copyOverage = (row: OverageRecord): OverageRecord => ({
    ...row,
    notices: { ...row.notices },
  });
  const locks = new Map<string, Promise<unknown>>();
  // One lock for every File: enough to serialize attaching in tests.
  let fileLock: Promise<unknown> = Promise.resolve();

  const locked: LockedFiles = {
    async lockFile(fileId) {
      const file = files.find((row) => row.id === fileId);
      return file ? { ...file } : null;
    },
    async liveAttachments(filter) {
      return attachments
        .filter((row) => {
          if (row.removedAt !== null) {
            return false;
          }
          if ("fileId" in filter) {
            return row.fileId === filter.fileId;
          }
          return (
            row.recordType === filter.recordType &&
            row.recordId === filter.recordId &&
            row.slot === filter.slot
          );
        })
        .map((row) => ({ ...row }));
    },
    async attachmentsRemovedAt(fileId, at) {
      return attachments
        .filter((row) => row.fileId === fileId && row.removedAt?.getTime() === at.getTime())
        .map((row) => ({ ...row }));
    },
    async addAttachment(attachment) {
      attachments.push({ ...attachment });
    },
    async setAttachmentRemovedAt(attachmentId, at) {
      const row = attachments.find((candidate) => candidate.id === attachmentId);
      if (row) {
        row.removedAt = at;
      }
    },
    async updateFile(fileId, change) {
      const row = files.find((candidate) => candidate.id === fileId);
      if (row) {
        Object.assign(row, change);
      }
    },
    async deleteFile(fileId) {
      const keptFiles = files.filter((row) => row.id !== fileId);
      const keptAttachments = attachments.filter((row) => row.fileId !== fileId);
      files.splice(0, files.length, ...keptFiles);
      attachments.splice(0, attachments.length, ...keptAttachments);
    },
  };
  let alarmRaised = false;

  function lockedOwner(owner: OwnerKey): LockedOwner {
    const mine = ownedBy(owner);
    return {
      ...locked,
      async activeOverage() {
        const row = overages.find((candidate) => mine(candidate) && candidate.endedAt === null);
        return row ? copyOverage(row) : null;
      },
      async overagesWithGraceAfter(since) {
        return overages
          .filter((row) => mine(row) && row.readOnlyAt > since)
          .map((row) => copyOverage(row));
      },
      async addOverage(overage) {
        overages.push(copyOverage(overage));
      },
      async updateOverage(overageId, change) {
        const row = overages.find((candidate) => candidate.id === overageId);
        if (row) {
          Object.assign(
            row,
            change.notices ? { ...change, notices: { ...change.notices } } : change,
          );
        }
      },
      async countedBytes() {
        return files
          .filter((file) => mine(file) && counted(file))
          .reduce((total, file) => total + file.size, 0);
      },
      async countedFilesNewestFirst() {
        return files
          .filter((file) => mine(file) && counted(file))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .map((file) => ({ ...file }));
      },
    };
  }

  return {
    uploads,
    files,
    attachments,
    overages,

    async withLockedOwner(owner, work) {
      const run = fileLock.catch(() => undefined).then(() => work(lockedOwner(owner)));
      fileLock = run;
      return await run;
    },

    async findActiveOverage(owner) {
      const row = overages.find((candidate) => ownedBy(owner)(candidate) && !candidate.endedAt);
      return row ? copyOverage(row) : null;
    },

    async findOwners() {
      const keys = new Map<string, OwnerKey>();
      for (const row of [...files.filter((file) => file.state !== "purged"), ...overages]) {
        if (!("endedAt" in row && row.endedAt)) {
          keys.set(`${row.ownerType}:${row.ownerId}`, {
            ownerType: row.ownerType,
            ownerId: row.ownerId,
          });
        }
      }
      return [...keys.values()];
    },

    async withLockedFiles(work) {
      const run = fileLock.catch(() => undefined).then(() => work(locked));
      fileLock = run;
      return await run;
    },

    async findAttachments({ recordType, recordId }) {
      return attachments
        .filter(
          (row) =>
            row.removedAt === null && row.recordType === recordType && row.recordId === recordId,
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .flatMap((attachment) => {
          const file = files.find((row) => row.id === attachment.fileId);
          return file ? [{ attachment: { ...attachment }, file: { ...file } }] : [];
        });
    },

    async findFileAttachments(fileId) {
      return attachments
        .filter((row) => row.removedAt === null && row.fileId === fileId)
        .map((row) => ({ ...row }));
    },

    async reserveUpload({ upload, inFlightSince }, check) {
      const sameOwner = (row: { ownerType: string; ownerId: string }) =>
        row.ownerType === upload.ownerType && row.ownerId === upload.ownerId;
      const ownerFiles = files.filter((file) => sameOwner(file) && file.state !== "purged");
      const inFlight = uploads.filter(
        (row) => sameOwner(row) && row.status === "uploading" && row.expiresAt > inFlightSince,
      );
      const ofKind = (row: { kind: string }) => row.kind === upload.kind;
      const refusal = check({
        pendingOfKind:
          ownerFiles.filter((file) => ofKind(file) && file.state === "pending").length +
          inFlight.filter(ofKind).length,
        filesOfKind: ownerFiles.filter(ofKind).length + inFlight.filter(ofKind).length,
        storedBytes: [...ownerFiles.filter(counted), ...inFlight].reduce(
          (total, row) => total + row.size,
          0,
        ),
        uploaderBytes: [...ownerFiles.filter(counted), ...inFlight]
          .filter((row) => row.uploaderId === upload.uploaderId)
          .reduce((total, row) => total + row.size, 0),
      });
      if (refusal === null) {
        uploads.push({ ...upload });
      }
      return refusal;
    },

    async findUpload(uploadId) {
      const upload = uploads.find((row) => row.id === uploadId);
      return upload ? { ...upload } : null;
    },

    async settleUpload(uploadId, decide) {
      const previous = locks.get(uploadId) ?? Promise.resolve();
      const run = previous
        .catch(() => undefined)
        .then(async () => {
          const upload = uploads.find((row) => row.id === uploadId) ?? null;
          const { decision, result } = await decide(upload ? { ...upload } : null);
          let refusal = null;
          if (decision.status === "completed" && decision.quotaCheck) {
            const { file } = decision;
            const { inFlightSince } = decision.quotaCheck;
            const mine = ownedBy({ ownerType: file.ownerType, ownerId: file.ownerId });
            refusal = await decision.quotaCheck.refusal({
              storedBytes: [
                ...files.filter((row) => mine(row) && counted(row)),
                ...uploads.filter(
                  (row) =>
                    mine(row) &&
                    row.id !== uploadId &&
                    row.status === "uploading" &&
                    row.expiresAt > inFlightSince,
                ),
              ].reduce((total, row) => total + row.size, 0),
            });
          }
          if (upload) {
            upload.status = refusal === null ? decision.status : "refused";
          }
          if (decision.status === "completed" && refusal === null) {
            files.push({ ...decision.file });
          }
          return refusal ?? result;
        });
      locks.set(uploadId, run);
      return await run;
    },

    async findFile(fileId) {
      const file = files.find((row) => row.id === fileId);
      return file ? { ...file } : null;
    },

    async findFileIds({ state, before }) {
      return files
        .filter((file) => {
          const since = state === "trashed" ? file.trashedAt : file.pendingSince;
          return file.state === state && since !== null && since < before;
        })
        .map((file) => file.id);
    },

    async listFileKeys(storageLocation) {
      return files
        .filter((file) => file.storageLocation === storageLocation && file.state !== "purged")
        .map((file) => ({ id: file.id, key: file.key }));
    },

    async removeExpiredUploads(before) {
      const expired = uploads.filter((row) => row.status === "uploading" && row.expiresAt < before);
      for (const row of expired) {
        uploads.splice(uploads.indexOf(row), 1);
      }
      return expired.length;
    },

    async totalStoredBytes() {
      return files
        .filter((file) => file.state !== "purged")
        .reduce((total, file) => total + file.size, 0);
    },

    async setStorageAlarm(raised) {
      const changed = alarmRaised !== raised;
      alarmRaised = raised;
      return changed;
    },

    async sumStoredBytesByUploader({ ownerType, ownerId }) {
      const byUploader = new Map<
        string,
        { uploaderId: string; fileCount: number; totalSize: number }
      >();
      for (const file of files) {
        if (file.ownerType !== ownerType || file.ownerId !== ownerId || file.state === "purged") {
          continue;
        }
        const usage = byUploader.get(file.uploaderId) ?? {
          uploaderId: file.uploaderId,
          fileCount: 0,
          totalSize: 0,
        };
        usage.fileCount += 1;
        usage.totalSize += file.size;
        byUploader.set(file.uploaderId, usage);
      }
      return [...byUploader.values()];
    },

    async findUploaderFiles({ ownerType, ownerId, uploaderId }) {
      return files
        .filter(
          (file) =>
            file.ownerType === ownerType &&
            file.ownerId === ownerId &&
            file.uploaderId === uploaderId &&
            file.state !== "purged",
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
        .map((file) => ({ ...file }));
    },

    async trashOwnerFiles({ ownerType, ownerId }, at) {
      const live = files.filter(
        (file) =>
          file.ownerType === ownerType &&
          file.ownerId === ownerId &&
          (file.state === "pending" || file.state === "attached"),
      );
      for (const file of live) {
        Object.assign(file, { state: "trashed", trashedAt: at, trashedBy: "beztack" });
      }
      return live.length;
    },

    async replaceUploader(uploaderId, pseudonym) {
      const organizations = new Set(
        files
          .filter((file) => file.ownerType === "organization" && file.uploaderId === uploaderId)
          .map((file) => file.ownerId),
      );
      const replaced = [...organizations].map((organizationId) => {
        const ofOrganization = files.filter(
          (file) => file.ownerType === "organization" && file.ownerId === organizationId,
        );
        const replacement = pseudonym([...new Set(ofOrganization.map((file) => file.uploaderId))]);
        for (const file of ofOrganization) {
          if (file.uploaderId === uploaderId) {
            file.uploaderId = replacement;
          }
        }
        return { organizationId, uploaderId: replacement };
      });
      const kept = uploads.filter((row) => row.uploaderId !== uploaderId);
      uploads.splice(0, uploads.length, ...kept);
      return replaced;
    },

    async sumStoredBytes({ ownerType, ownerId }) {
      return files
        .filter((file) => file.ownerType === ownerType && file.ownerId === ownerId && counted(file))
        .reduce((total, file) => total + file.size, 0);
    },
  };
}

type TestMembership = { userId: string; organizationId: string; role?: string };

export type FilesTestWorld = {
  /** A list, or a function read on every check, such as one over better-auth's own rows. */
  memberships?: TestMembership[] | (() => TestMembership[]);
  /** Records of the `test-product` record type, by id. */
  records?: Record<string, TestRecord>;
  kinds?: Record<string, FileKindDeclaration>;
  /** `false` relays uploads through Beztack, like `fs` in development. */
  directUpload?: boolean;
  registry?: FileRegistry;
  /** The storage alarm's threshold. Default: no alarm. */
  storageAlarmBytes?: number;
  now?: Date;
  /** Each File owner's Storage quota in bytes, `null` for unlimited. Default: unlimited. */
  quotaBytes?: (owner: FileOwner) => number | null;
  /** Each File owner's quota before and after a change in contributions. Default: unchanged. */
  quotaChange?: (
    owner: FileOwner,
    change: ContributionChange,
  ) => { before: number | null; after: number | null };
  /** A fake Storage allowance source. Default: no member has one. */
  allowanceBytes?: (input: { organizationId: string; userId: string }) => number | null;
  /** Each File owner's grace period in days, from its tier. Default: the module's. */
  graceDays?: (owner: FileOwner) => number;
  /** Replaces the recording of overage notices, e.g. to make sending fail. */
  notifyOwner?: (notice: OverageNotice) => Promise<void>;
};

/** The Files module over files-sdk's `memory` adapter and an in-memory registry. */
export function createFilesTestModule(world: FilesTestWorld = {}) {
  const instance: StorageInstance = {
    ...memoryStorage(),
    directUpload: world.directUpload ?? true,
  };
  const privateInstance: StorageInstance = {
    ...memoryPrivateStorage(),
    directUpload: world.directUpload ?? true,
  };
  const { adapter } = instance;
  const adapters = { public: adapter, private: privateInstance.adapter };
  const registry = world.registry ?? createMemoryFileRegistry();
  const declaration: FilesDeclaration = {
    storage: { public: () => instance, private: () => privateInstance },
    kinds: world.kinds ?? TEST_FILE_KINDS,
    records: testRecordTypes(world.records ?? {}),
  };
  const listed = world.memberships ?? [];
  const memberships = () => (typeof listed === "function" ? listed() : listed);
  let clock = world.now ?? new Date("2026-12-06T12:00:00.000Z");
  let ids = 0;
  const notices: OperatorNotice[] = [];
  const overageNotices: OverageNotice[] = [];

  const files = createFiles({
    declaration,
    registry,
    isMember: async (userId, organizationId) =>
      memberships().some(
        (membership) =>
          membership.userId === userId && membership.organizationId === organizationId,
      ),
    isOrganizationAdmin: async (userId, organizationId) =>
      memberships().some(
        (membership) =>
          membership.userId === userId &&
          membership.organizationId === organizationId &&
          (membership.role === "admin" || membership.role === "owner"),
      ),
    storageQuota: async ({ owner }) => world.quotaBytes?.(owner) ?? null,
    async storageQuotaChange({ owner, change }) {
      if (world.quotaChange) {
        return world.quotaChange(owner, change);
      }
      const quota = world.quotaBytes?.(owner) ?? null;
      return { before: quota, after: quota };
    },
    storageAllowance: async (input) => world.allowanceBytes?.(input) ?? null,
    relayUrl: (uploadId) => `http://api.test/api/files/uploads/${uploadId}`,
    storageAlarmBytes: world.storageAlarmBytes,
    async notifyOperator(notice) {
      notices.push(notice);
    },
    ...(world.graceDays
      ? { graceDays: async (owner: FileOwner) => world.graceDays?.(owner) ?? 0 }
      : {}),
    notifyOwner:
      world.notifyOwner ??
      (async (notice) => {
        overageNotices.push(notice);
      }),
    now: () => clock,
    newId: () => `id_${String(++ids).padStart(4, "0")}`,
  });

  /** What a browser does with an upload link. */
  const browser = {
    async send(link: UploadLink, bytes: Uint8Array, type?: string) {
      const contentType =
        type ?? (link.method === "PUT" ? link.headers?.["Content-Type"] : undefined) ?? "";
      const url = new URL(link.url);
      if (url.protocol === "memory:") {
        // A signed link writes exactly the key it names, in the instance
        // that signed it.
        const key = `${url.host}${url.pathname}`;
        const upload = await registry.findUpload(key.slice("staging/".length));
        const target = upload?.storageLocation === "private" ? adapters.private : adapter;
        await target.upload(key, bytes, { contentType });
        return;
      }
      const uploadId = url.pathname.split("/").at(-1) ?? "";
      await files.writeStagedUpload({
        uploadId,
        size: bytes.byteLength,
        type: contentType,
        readBody: async () => bytes,
      });
    },

    /**
     * Open a link `/files/<id>` answered: a storage URL, or a link to
     * `/files/<id>` itself that Beztack signed. Answers the bytes.
     */
    async read(url: string): Promise<Uint8Array> {
      const parsed = new URL(url, "http://api.test");
      if (parsed.protocol === "memory:") {
        // A public `memory://` URL names its key.
        return new Uint8Array(
          await (await adapter.download(`${parsed.host}${parsed.pathname}`)).arrayBuffer(),
        );
      }
      const fileId = parsed.pathname.split("/").at(-1) ?? "";
      const link = await files.resolveLink(fileId, {
        signed: {
          expires: parsed.searchParams.get("expires") ?? "",
          signature: parsed.searchParams.get("signature") ?? "",
        },
      });
      if (link.type !== "stream") {
        throw new Error(`expected the bytes, got a ${link.type} link`);
      }
      return new Uint8Array(await new Response(link.body).arrayBuffer());
    },
  };

  return {
    ...files,
    browser,
    /** What the operator was told, in order. */
    notices,
    /** What File owners were told about their overages, in order. */
    overageNotices,
    now: () => clock,
    advance(ms: number) {
      clock = new Date(clock.getTime() + ms);
    },
    /** Request, send and complete in one go. */
    async upload(actor: FilesActor, kind: string, bytes: Uint8Array, type: string) {
      const upload = await files.requestUpload({ actor, kind, size: bytes.byteLength, type });
      await browser.send(upload.link, bytes, type);
      return await files.completeUpload({ actor, uploadId: upload.uploadId });
    },
    storage: {
      async list() {
        return (await adapter.list()).items;
      },
      /** An object written behind the File registry's back. */
      async put(key: string, bytes: Uint8Array) {
        await adapter.upload(key, bytes, { contentType: "application/octet-stream" });
      },
      /** Bytes lost behind the File registry's back. */
      async remove(key: string) {
        await adapter.delete(key);
      },
      async bytes(key: string) {
        return new Uint8Array(await (await adapter.download(key)).arrayBuffer());
      },
    },
  };
}
