import {
  fileAttachment as attachmentTable,
  file as fileTable,
  fileStorageAlarm as fileStorageAlarmTable,
  fileStorageOverage as overageTable,
  fileUpload as fileUploadTable,
} from "@beztack/db";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import type { FileOwnerType, FileState, OverageNoticeKind } from "../contract";
import type {
  AttachmentRecord,
  FileRecord,
  FileRegistry,
  LockedFiles,
  LockedOwner,
  OverageRecord,
  OwnerKey,
  QuotaCheck,
  UploadRecord,
} from "./registry";

type Database = (typeof import("@beztack/db"))["db"];

/** The one storage alarm row. */
const STORAGE_ALARM_ID = "total";

type UploadRow = typeof fileUploadTable.$inferSelect;
type FileRow = typeof fileTable.$inferSelect;
type AttachmentRow = typeof attachmentTable.$inferSelect;
type OverageRow = typeof overageTable.$inferSelect;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function toUpload(row: UploadRow): UploadRecord {
  return {
    id: row.id,
    ownerType: row.ownerType as FileOwnerType,
    ownerId: row.ownerId,
    uploaderId: row.uploaderId,
    kind: row.kind,
    storageLocation: row.storageLocation,
    size: row.size,
    contentType: row.contentType,
    expiresAt: row.expiresAt,
    status: row.status as UploadRecord["status"],
  };
}

function toFile(row: FileRow): FileRecord {
  return {
    id: row.id,
    uploadId: row.uploadId,
    ownerType: row.ownerType as FileOwnerType,
    ownerId: row.ownerId,
    uploaderId: row.uploaderId,
    kind: row.kind,
    storageLocation: row.storageLocation,
    key: row.key,
    size: row.size,
    contentType: row.contentType,
    hash: row.hash,
    state: row.state as FileState,
    createdAt: row.createdAt,
    trashedAt: row.trashedAt,
    trashedBy: row.trashedBy as FileRecord["trashedBy"],
    pendingSince: row.pendingSince,
  };
}

function toAttachment(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    fileId: row.fileId,
    recordType: row.recordType,
    recordId: row.recordId,
    slot: row.slot,
    createdAt: row.createdAt,
    removedAt: row.removedAt,
  };
}

/** What a Storage quota counts: Files not purged, except those Beztack trashed. */
const counted = and(
  ne(fileTable.state, "purged"),
  sql`${fileTable.trashedBy} is distinct from 'beztack'`,
);

function ownedBy(owner: OwnerKey) {
  return and(eq(fileTable.ownerType, owner.ownerType), eq(fileTable.ownerId, owner.ownerId));
}

function overageOwnedBy(owner: OwnerKey) {
  return and(eq(overageTable.ownerType, owner.ownerType), eq(overageTable.ownerId, owner.ownerId));
}

function toOverage(row: OverageRow): OverageRecord {
  const notices: OverageRecord["notices"] = {};
  for (const [kind, at] of Object.entries(row.notices)) {
    notices[kind as OverageNoticeKind] = new Date(at);
  }
  return {
    id: row.id,
    ownerType: row.ownerType as FileOwnerType,
    ownerId: row.ownerId,
    startedAt: row.startedAt,
    readOnlyAt: row.readOnlyAt,
    trashAt: row.trashAt,
    consumesAllowance: row.consumesAllowance,
    endedAt: row.endedAt,
    notices,
  };
}

function noticesColumn(notices: OverageRecord["notices"]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(notices).map(([kind, at]) => [kind, (at as Date).toISOString()]),
  );
}

/** The lock `reserveUpload` and every owner-wide change take, per File owner. */
async function lockOwner(tx: Transaction, owner: OwnerKey): Promise<void> {
  const lockKey = `files:${owner.ownerType}:${owner.ownerId}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
}

/**
 * Run a completed upload's quota check under its File owner's lock, with the
 * owner's usage except the upload itself.
 */
async function checkQuota<Refusal>(
  tx: Transaction,
  file: FileRecord,
  uploadId: string,
  check: QuotaCheck<Refusal>,
): Promise<Refusal | null> {
  const owner: OwnerKey = { ownerType: file.ownerType, ownerId: file.ownerId };
  await lockOwner(tx, owner);
  const [files] = await tx
    .select({ bytes: sql<string>`coalesce(sum(${fileTable.size}), 0)` })
    .from(fileTable)
    .where(and(ownedBy(owner), counted));
  const [inFlight] = await tx
    .select({ bytes: sql<string>`coalesce(sum(${fileUploadTable.size}), 0)` })
    .from(fileUploadTable)
    .where(
      and(
        eq(fileUploadTable.ownerType, owner.ownerType),
        eq(fileUploadTable.ownerId, owner.ownerId),
        eq(fileUploadTable.status, "uploading"),
        gt(fileUploadTable.expiresAt, check.inFlightSince),
        ne(fileUploadTable.id, uploadId),
      ),
    );
  return await check.refusal({
    storedBytes: Number(files?.bytes ?? 0) + Number(inFlight?.bytes ?? 0),
  });
}

function lockedOwner(tx: Transaction, owner: OwnerKey): LockedOwner {
  return {
    ...lockedFiles(tx),

    async activeOverage() {
      const [row] = await tx
        .select()
        .from(overageTable)
        .where(and(overageOwnedBy(owner), isNull(overageTable.endedAt)));
      return row ? toOverage(row) : null;
    },

    async overagesWithGraceAfter(since) {
      const rows = await tx
        .select()
        .from(overageTable)
        .where(and(overageOwnedBy(owner), gt(overageTable.readOnlyAt, since)));
      return rows.map(toOverage);
    },

    async addOverage(overage) {
      await tx.insert(overageTable).values({ ...overage, notices: noticesColumn(overage.notices) });
    },

    async updateOverage(overageId, change) {
      await tx
        .update(overageTable)
        .set({
          ...(change.endedAt === undefined ? {} : { endedAt: change.endedAt }),
          ...(change.notices ? { notices: noticesColumn(change.notices) } : {}),
        })
        .where(eq(overageTable.id, overageId));
    },

    async countedBytes() {
      const [row] = await tx
        .select({ value: sql<string>`coalesce(sum(${fileTable.size}), 0)` })
        .from(fileTable)
        .where(and(ownedBy(owner), counted));
      return Number(row?.value ?? 0);
    },

    async countedFilesNewestFirst() {
      const rows = await tx
        .select()
        .from(fileTable)
        .where(and(ownedBy(owner), counted))
        .orderBy(desc(fileTable.createdAt), desc(fileTable.id));
      return rows.map(toFile);
    },
  };
}

function lockedFiles(tx: Transaction): LockedFiles {
  return {
    async lockFile(fileId) {
      const [row] = await tx.select().from(fileTable).where(eq(fileTable.id, fileId)).for("update");
      return row ? toFile(row) : null;
    },

    async liveAttachments(filter) {
      const where =
        "fileId" in filter
          ? eq(attachmentTable.fileId, filter.fileId)
          : and(
              eq(attachmentTable.recordType, filter.recordType),
              eq(attachmentTable.recordId, filter.recordId),
              eq(attachmentTable.slot, filter.slot),
            );
      const rows = await tx
        .select()
        .from(attachmentTable)
        .where(and(where, isNull(attachmentTable.removedAt)))
        .orderBy(asc(attachmentTable.createdAt));
      return rows.map(toAttachment);
    },

    async attachmentsRemovedAt(fileId, at) {
      const rows = await tx
        .select()
        .from(attachmentTable)
        .where(and(eq(attachmentTable.fileId, fileId), eq(attachmentTable.removedAt, at)));
      return rows.map(toAttachment);
    },

    async addAttachment(attachment) {
      await tx.insert(attachmentTable).values(attachment);
    },

    async setAttachmentRemovedAt(attachmentId, at) {
      await tx
        .update(attachmentTable)
        .set({ removedAt: at })
        .where(eq(attachmentTable.id, attachmentId));
    },

    async updateFile(fileId, change) {
      await tx.update(fileTable).set(change).where(eq(fileTable.id, fileId));
    },

    async deleteFile(fileId) {
      // Its Attachments go with it (ON DELETE CASCADE).
      await tx.delete(fileTable).where(eq(fileTable.id, fileId));
    },
  };
}

/** The File registry on Postgres. */
export function createDatabaseFileRegistry(db: Database): FileRegistry {
  return {
    async reserveUpload({ upload, inFlightSince }, check) {
      return await db.transaction(async (tx) => {
        // Serialize reservations per File owner for the rest of the
        // transaction, so two requests never both see room under a cap or
        // the Storage quota.
        await lockOwner(tx, upload);

        const [files] = await tx
          .select({
            pendingOfKind: sql<number>`count(*) filter (where ${fileTable.kind} = ${upload.kind} and ${fileTable.state} = 'pending')::int`,
            ofKind: sql<number>`count(*) filter (where ${fileTable.kind} = ${upload.kind})::int`,
            // Files Beztack trashed do not count toward the quota.
            bytes: sql<string>`coalesce(sum(${fileTable.size}) filter (where ${fileTable.trashedBy} is distinct from 'beztack'), 0)`,
            uploaderBytes: sql<string>`coalesce(sum(${fileTable.size}) filter (where ${fileTable.uploaderId} = ${upload.uploaderId} and ${fileTable.trashedBy} is distinct from 'beztack'), 0)`,
          })
          .from(fileTable)
          .where(
            and(
              eq(fileTable.ownerType, upload.ownerType),
              eq(fileTable.ownerId, upload.ownerId),
              ne(fileTable.state, "purged"),
            ),
          );
        const [inFlight] = await tx
          .select({
            ofKind: sql<number>`count(*) filter (where ${fileUploadTable.kind} = ${upload.kind})::int`,
            bytes: sql<string>`coalesce(sum(${fileUploadTable.size}), 0)`,
            uploaderBytes: sql<string>`coalesce(sum(${fileUploadTable.size}) filter (where ${fileUploadTable.uploaderId} = ${upload.uploaderId}), 0)`,
          })
          .from(fileUploadTable)
          .where(
            and(
              eq(fileUploadTable.ownerType, upload.ownerType),
              eq(fileUploadTable.ownerId, upload.ownerId),
              eq(fileUploadTable.status, "uploading"),
              gt(fileUploadTable.expiresAt, inFlightSince),
            ),
          );

        // sum() answers numeric, which the driver hands over as a string.
        const refusal = check({
          pendingOfKind: (files?.pendingOfKind ?? 0) + (inFlight?.ofKind ?? 0),
          filesOfKind: (files?.ofKind ?? 0) + (inFlight?.ofKind ?? 0),
          storedBytes: Number(files?.bytes ?? 0) + Number(inFlight?.bytes ?? 0),
          uploaderBytes: Number(files?.uploaderBytes ?? 0) + Number(inFlight?.uploaderBytes ?? 0),
        });
        if (refusal === null) {
          await tx.insert(fileUploadTable).values(upload);
        }
        return refusal;
      });
    },

    async findUpload(uploadId) {
      const [row] = await db
        .select()
        .from(fileUploadTable)
        .where(eq(fileUploadTable.id, uploadId))
        .limit(1);
      return row ? toUpload(row) : null;
    },

    async settleUpload(uploadId, decide) {
      return await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(fileUploadTable)
          .where(eq(fileUploadTable.id, uploadId))
          .for("update");
        const { decision, result } = await decide(row ? toUpload(row) : null);
        const refusal =
          decision.status === "completed" && decision.quotaCheck
            ? await checkQuota(tx, decision.file, uploadId, decision.quotaCheck)
            : null;
        if (decision.status === "completed" && refusal === null) {
          await tx.insert(fileTable).values(decision.file);
        }
        await tx
          .update(fileUploadTable)
          .set({ status: refusal === null ? decision.status : "refused" })
          .where(eq(fileUploadTable.id, uploadId));
        return refusal ?? result;
      });
    },

    async findFile(fileId) {
      const [row] = await db.select().from(fileTable).where(eq(fileTable.id, fileId)).limit(1);
      return row ? toFile(row) : null;
    },

    async withLockedFiles(work) {
      return await db.transaction(async (tx) => await work(lockedFiles(tx)));
    },

    async withLockedOwner(owner, work) {
      return await db.transaction(async (tx) => {
        await lockOwner(tx, owner);
        return await work(lockedOwner(tx, owner));
      });
    },

    async findActiveOverage(owner) {
      const [row] = await db
        .select()
        .from(overageTable)
        .where(and(overageOwnedBy(owner), isNull(overageTable.endedAt)))
        .limit(1);
      return row ? toOverage(row) : null;
    },

    async findOwners() {
      const rows = await db
        .selectDistinct({ ownerType: fileTable.ownerType, ownerId: fileTable.ownerId })
        .from(fileTable)
        .where(ne(fileTable.state, "purged"))
        .union(
          db
            .selectDistinct({ ownerType: overageTable.ownerType, ownerId: overageTable.ownerId })
            .from(overageTable)
            .where(isNull(overageTable.endedAt)),
        );
      return rows.map((row) => ({
        ownerType: row.ownerType as FileOwnerType,
        ownerId: row.ownerId,
      }));
    },

    async findAttachments({ recordType, recordId }) {
      const rows = await db
        .select({ attachment: attachmentTable, file: fileTable })
        .from(attachmentTable)
        .innerJoin(fileTable, eq(fileTable.id, attachmentTable.fileId))
        .where(
          and(
            eq(attachmentTable.recordType, recordType),
            eq(attachmentTable.recordId, recordId),
            isNull(attachmentTable.removedAt),
          ),
        )
        .orderBy(asc(attachmentTable.createdAt), asc(attachmentTable.id));
      return rows.map((row) => ({
        attachment: toAttachment(row.attachment),
        file: toFile(row.file),
      }));
    },

    async findFileIds({ state, before }) {
      const since = state === "trashed" ? fileTable.trashedAt : fileTable.pendingSince;
      const rows = await db
        .select({ id: fileTable.id })
        .from(fileTable)
        .where(and(eq(fileTable.state, state), lt(since, before)));
      return rows.map((row) => row.id);
    },

    async findFileAttachments(fileId) {
      const rows = await db
        .select()
        .from(attachmentTable)
        .where(and(eq(attachmentTable.fileId, fileId), isNull(attachmentTable.removedAt)))
        .orderBy(asc(attachmentTable.createdAt), asc(attachmentTable.id));
      return rows.map(toAttachment);
    },

    async listFileKeys(storageLocation) {
      return await db
        .select({ id: fileTable.id, key: fileTable.key })
        .from(fileTable)
        .where(and(eq(fileTable.storageLocation, storageLocation), ne(fileTable.state, "purged")));
    },

    async removeExpiredUploads(before) {
      const removed = await db
        .delete(fileUploadTable)
        .where(and(eq(fileUploadTable.status, "uploading"), lt(fileUploadTable.expiresAt, before)))
        .returning({ id: fileUploadTable.id });
      return removed.length;
    },

    async sumStoredBytesByUploader({ ownerType, ownerId }) {
      const rows = await db
        .select({
          uploaderId: fileTable.uploaderId,
          fileCount: sql<number>`count(*)::int`,
          totalSize: sql<string>`sum(${fileTable.size})`,
        })
        .from(fileTable)
        .where(
          and(
            eq(fileTable.ownerType, ownerType),
            eq(fileTable.ownerId, ownerId),
            ne(fileTable.state, "purged"),
          ),
        )
        .groupBy(fileTable.uploaderId);
      // sum() is numeric, which the driver hands over as a string.
      return rows.map((row) => ({ ...row, totalSize: Number(row.totalSize) }));
    },

    async findUploaderFiles({ ownerType, ownerId, uploaderId }) {
      const rows = await db
        .select()
        .from(fileTable)
        .where(
          and(
            eq(fileTable.ownerType, ownerType),
            eq(fileTable.ownerId, ownerId),
            eq(fileTable.uploaderId, uploaderId),
            ne(fileTable.state, "purged"),
          ),
        )
        .orderBy(desc(fileTable.createdAt), desc(fileTable.id));
      return rows.map(toFile);
    },

    async trashOwnerFiles({ ownerType, ownerId }, at) {
      // One statement: each row it trashes is locked, so an Attachment being
      // added at that moment finishes first, and its File is trashed after.
      const trashed = await db
        .update(fileTable)
        .set({ state: "trashed", trashedAt: at, trashedBy: "beztack" })
        .where(
          and(
            eq(fileTable.ownerType, ownerType),
            eq(fileTable.ownerId, ownerId),
            inArray(fileTable.state, ["pending", "attached"]),
          ),
        )
        .returning({ id: fileTable.id });
      return trashed.length;
    },

    async replaceUploader(uploaderId, pseudonym) {
      const organizations = await db
        .selectDistinct({ id: fileTable.ownerId })
        .from(fileTable)
        .where(and(eq(fileTable.ownerType, "organization"), eq(fileTable.uploaderId, uploaderId)));
      const replaced: Array<{ organizationId: string; uploaderId: string }> = [];
      for (const { id: organizationId } of organizations) {
        replaced.push(
          await db.transaction(async (tx) => {
            // The lock upload reservations take, so two deleted Uploaders of
            // one organization never get the same pseudonym.
            const lockKey = `files:organization:${organizationId}`;
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
            const ofOrganization = and(
              eq(fileTable.ownerType, "organization"),
              eq(fileTable.ownerId, organizationId),
            );
            const taken = await tx
              .selectDistinct({ uploaderId: fileTable.uploaderId })
              .from(fileTable)
              .where(ofOrganization);
            const replacement = pseudonym(taken.map((row) => row.uploaderId));
            await tx
              .update(fileTable)
              .set({ uploaderId: replacement })
              .where(and(ofOrganization, eq(fileTable.uploaderId, uploaderId)));
            return { organizationId, uploaderId: replacement };
          }),
        );
      }
      await db.delete(fileUploadTable).where(eq(fileUploadTable.uploaderId, uploaderId));
      return replaced;
    },

    async sumStoredBytes({ ownerType, ownerId }) {
      const [row] = await db
        .select({ value: sql<string>`coalesce(sum(${fileTable.size}), 0)` })
        .from(fileTable)
        .where(and(ownedBy({ ownerType, ownerId }), counted));
      // Postgres answers sum() as numeric, which the driver hands over as a string.
      return Number(row?.value ?? 0);
    },

    async totalStoredBytes() {
      const [row] = await db
        .select({ value: sql<string>`coalesce(sum(${fileTable.size}), 0)` })
        .from(fileTable)
        .where(ne(fileTable.state, "purged"));
      return Number(row?.value ?? 0);
    },

    async setStorageAlarm(raised, at) {
      if (raised) {
        // Inserts the row the first time; afterwards raises it only if it was
        // lowered, so concurrent checks raise it once.
        const changed = await db
          .insert(fileStorageAlarmTable)
          .values({ id: STORAGE_ALARM_ID, raisedAt: at })
          .onConflictDoUpdate({
            target: fileStorageAlarmTable.id,
            set: { raisedAt: at },
            setWhere: sql`${fileStorageAlarmTable.raisedAt} is null`,
          })
          .returning({ id: fileStorageAlarmTable.id });
        return changed.length > 0;
      }
      const changed = await db
        .update(fileStorageAlarmTable)
        .set({ raisedAt: null })
        .where(
          and(
            eq(fileStorageAlarmTable.id, STORAGE_ALARM_ID),
            isNotNull(fileStorageAlarmTable.raisedAt),
          ),
        )
        .returning({ id: fileStorageAlarmTable.id });
      return changed.length > 0;
    },
  };
}
