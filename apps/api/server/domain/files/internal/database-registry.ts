import {
  fileAttachment as attachmentTable,
  file as fileTable,
  fileUpload as fileUploadTable,
} from "@beztack/db";
import { and, asc, count, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { FileOwnerType, FileState } from "../contract";
import type {
  AttachmentRecord,
  FileRecord,
  FileRegistry,
  LockedFiles,
  UploadRecord,
} from "./registry";

type Database = (typeof import("@beztack/db"))["db"];

type UploadRow = typeof fileUploadTable.$inferSelect;
type FileRow = typeof fileTable.$inferSelect;
type AttachmentRow = typeof attachmentTable.$inferSelect;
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
    state: row.state as FileState,
    createdAt: row.createdAt,
    trashedAt: row.trashedAt,
    trashedBy: row.trashedBy as FileRecord["trashedBy"],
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
  };
}

/** The File registry on Postgres. */
export function createDatabaseFileRegistry(db: Database): FileRegistry {
  return {
    async reserveUpload({ upload, cap, inFlightSince }) {
      return await db.transaction(async (tx) => {
        // Serialize reservations per owner and kind for the rest of the
        // transaction, so two requests never both see room under the cap.
        const lockKey = `files:${upload.ownerType}:${upload.ownerId}:${upload.kind}`;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);

        const [pending] = await tx
          .select({ value: count() })
          .from(fileTable)
          .where(
            and(
              eq(fileTable.ownerType, upload.ownerType),
              eq(fileTable.ownerId, upload.ownerId),
              eq(fileTable.kind, upload.kind),
              eq(fileTable.state, "pending"),
            ),
          );
        const [inFlight] = await tx
          .select({ value: count() })
          .from(fileUploadTable)
          .where(
            and(
              eq(fileUploadTable.ownerType, upload.ownerType),
              eq(fileUploadTable.ownerId, upload.ownerId),
              eq(fileUploadTable.kind, upload.kind),
              eq(fileUploadTable.status, "uploading"),
              gt(fileUploadTable.expiresAt, inFlightSince),
            ),
          );
        if ((pending?.value ?? 0) + (inFlight?.value ?? 0) >= cap) {
          return "cap_reached" as const;
        }

        await tx.insert(fileUploadTable).values(upload);
        return "reserved" as const;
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
        if (decision.status === "completed") {
          await tx.insert(fileTable).values(decision.file);
        }
        await tx
          .update(fileUploadTable)
          .set({ status: decision.status })
          .where(eq(fileUploadTable.id, uploadId));
        return result;
      });
    },

    async findFile(fileId) {
      const [row] = await db.select().from(fileTable).where(eq(fileTable.id, fileId)).limit(1);
      return row ? toFile(row) : null;
    },

    async withLockedFiles(work) {
      return await db.transaction(async (tx) => await work(lockedFiles(tx)));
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

    async sumStoredBytes({ ownerType, ownerId }) {
      const [row] = await db
        .select({ value: sql<string>`coalesce(sum(${fileTable.size}), 0)` })
        .from(fileTable)
        .where(
          and(
            eq(fileTable.ownerType, ownerType),
            eq(fileTable.ownerId, ownerId),
            ne(fileTable.state, "purged"),
          ),
        );
      // Postgres answers sum() as numeric, which the driver hands over as a string.
      return Number(row?.value ?? 0);
    },
  };
}
