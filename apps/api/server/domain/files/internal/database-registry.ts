import {
  file as fileTable,
  fileStorageAlarm as fileStorageAlarmTable,
  fileUpload as fileUploadTable,
} from "@beztack/db";
import { and, count, eq, gt, isNotNull, lt, ne, sql } from "drizzle-orm";
import type { FileOwnerType, FileState } from "../contract";
import type { FileRecord, FileRegistry, UploadRecord } from "./registry";

type Database = (typeof import("@beztack/db"))["db"];

/** The one storage alarm row. */
const STORAGE_ALARM_ID = "total";

type UploadRow = typeof fileUploadTable.$inferSelect;
type FileRow = typeof fileTable.$inferSelect;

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
