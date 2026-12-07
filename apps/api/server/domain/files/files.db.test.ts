/**
 * The Files module on the real File registry: Postgres and files-sdk's
 * `memory` adapter.
 *
 * The in-memory registry in `testing.ts` cannot show what this file proves:
 * the cap holds when requests race on separate connections, and a row lock
 * lets an upload complete once, and Attachments change under File row locks.
 * Runs when TEST_DATABASE_URL names a throwaway
 * database whose name ends in `_test` (the schema is dropped and rebuilt from
 * the real migrations); skipped otherwise, except on CI, where it must run.
 */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule, roughTestPhoto, TEST_FILE_KINDS, testImage } from "./testing";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the Files tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../../packages/db/drizzle");
const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const PRODUCT = { type: "test-product", id: "product_1" };
const OTHER_MEMBER = { userId: "user_other", activeOrganizationId: "org_1" };
const PHOTO = await testImage("jpeg");
const DAY_MS = 24 * 60 * 60 * 1000;

type Modules = {
  dbModule: typeof import("@beztack/db");
  registryModule: typeof import("./internal/database-registry");
};

function assertThrowawayDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
  }
}

describe.skipIf(!TEST_DATABASE_URL)("Files on Postgres", () => {
  let modules: Modules;

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    assertThrowawayDatabase(url);
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    const [dbModule, registryModule, { migrate }] = await Promise.all([
      import("@beztack/db"),
      import("./internal/database-registry"),
      import("drizzle-orm/postgres-js/migrator"),
    ]);
    modules = { dbModule, registryModule };

    await dbModule.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await dbModule.db.execute(sql`DROP SCHEMA public CASCADE`);
    await dbModule.db.execute(sql`CREATE SCHEMA public`);
    await migrate(dbModule.db, { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    await modules?.dbModule.db.$client.end();
  });

  beforeEach(async () => {
    const { db, file, fileStorageAlarm, fileStorageOverage, fileUpload } = modules.dbModule;
    await db.delete(fileStorageOverage);
    await db.delete(file);
    await db.delete(fileUpload);
    await db.delete(fileStorageAlarm);
  });

  function world(
    kinds = TEST_FILE_KINDS,
    quotaBytes?: number | (() => number | null),
    allowanceBytes?: (input: { userId: string }) => number | null,
    storageAlarmBytes?: number,
  ) {
    return createFilesTestModule({
      storageAlarmBytes,
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: OTHER_MEMBER.userId, organizationId: "org_1" },
        { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      ],
      records: { product_1: { organizationId: "org_1" } },
      kinds,
      quotaBytes: typeof quotaBytes === "function" ? quotaBytes : () => quotaBytes ?? null,
      allowanceBytes,
      registry: modules.registryModule.createDatabaseFileRegistry(modules.dbModule.db),
      // Postgres compares expiry against real time.
      now: new Date(),
    });
  }

  it("records a Pending File and serves it through its stable link", async () => {
    const files = world();

    const file = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    expect(file).toMatchObject({
      owner: { type: "organization", id: "org_1" },
      state: "pending",
    });
    const [stored] = await files.storage.list();
    expect(file.size).toBe(stored?.size);
    expect(stored?.key).toMatch(/^orgs\/org_1\/product-photo\//);
    expect(await files.resolveLink(file.id)).toEqual({
      type: "redirect",
      url: `memory://${stored?.key}`,
    });
  });

  it("keeps the real size, hash and detected type of an inspected File", async () => {
    const files = world();
    const photo = await testImage("jpeg", { gps: true });

    const file = await files.upload(MEMBER, "product-photo", photo, "image/jpeg");

    const [stored] = await files.storage.list();
    const bytes = await files.storage.bytes(stored?.key ?? "");
    const registry = modules.registryModule.createDatabaseFileRegistry(modules.dbModule.db);
    expect(await registry.findFile(file.id)).toMatchObject({
      size: bytes.byteLength,
      contentType: "image/jpeg",
      hash: createHash("sha256").update(bytes).digest("hex"),
    });
  });

  it("sums a File owner's stored bytes as a number, Trashed Files included until purged", async () => {
    const files = world();
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);

    const first = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const purged = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const trashed = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: purged.id });
    await files.trash({ actor: MEMBER, fileId: trashed.id });
    await files.purge({ actor: ADMIN, fileId: purged.id, confirm: true });

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      first.size + trashed.size,
    );
    expect(await files.storage.list()).toHaveLength(2);
  });

  it("refuses the 51st concurrent Pending File of one owner and kind under parallel requests", async () => {
    const files = world();
    const requests = Array.from({ length: 60 }, () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      }),
    );

    const results = await Promise.allSettled(requests);

    const refused = results.filter((result) => result.status === "rejected");
    expect(results.length - refused.length).toBe(50);
    for (const result of refused) {
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        code: "pending_file_cap_reached",
      });
    }
  });

  it("counts Pending Files and uploads in flight together against the cap", async () => {
    const files = world({
      "product-photo": { ...TEST_FILE_KINDS["product-photo"], pendingCap: 2 } as never,
    });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: 8,
      type: "image/jpeg",
    });

    const error = await files
      .requestUpload({ actor: MEMBER, kind: "product-photo", size: 8, type: "image/jpeg" })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(FilesError);
    expect(error).toMatchObject({ code: "pending_file_cap_reached" });
  });

  it("completes an upload once when two completions race", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO);
    const complete = () => files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });

    const results = await Promise.allSettled([complete(), complete(), complete()]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    for (const result of results.filter((entry) => entry.status === "rejected")) {
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        code: "upload_already_completed",
      });
    }
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("replaces a record's File, trashing the old one, and restores it with its Attachment", async () => {
    const files = world();
    const first = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const second = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: first.id, record: PRODUCT, slot: "photo" });

    await files.attach({
      actor: MEMBER,
      fileId: second.id,
      record: PRODUCT,
      slot: "photo",
      replace: true,
    });

    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: second.id, state: "attached" }) },
    ]);
    await expect(files.resolveLink(first.id)).rejects.toMatchObject({ code: "file_not_found" });

    const restored = await files.restore({ actor: ADMIN, fileId: first.id });

    expect(restored.state).toBe("attached");
    expect(
      (await files.attachments({ actor: MEMBER, record: PRODUCT })).map(({ file }) => file.id),
    ).toEqual([first.id, second.id]);
  });

  it("lets only the readers of a Private File's live Attachments read it", async () => {
    const files = world();
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const invoice = await files.upload(MEMBER, "invoice", pdf, "application/pdf");
    await files.attach({ actor: MEMBER, fileId: invoice.id, record: PRODUCT, slot: "invoice" });
    const outsider = { userId: "user_outsider", activeOrganizationId: null };

    const link = await files.resolveLink(invoice.id, { viewer: async () => OTHER_MEMBER });

    expect(link.type).toBe("signed");
    if (link.type === "signed") {
      expect(await files.browser.read(link.url)).toEqual(pdf);
    }
    await expect(
      files.resolveLink(invoice.id, { viewer: async () => outsider }),
    ).rejects.toMatchObject({ code: "file_not_found" });
  });

  it("records one Attachment when the same File is attached to one slot in parallel", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const attach = () =>
      files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    const results = await Promise.allSettled([attach(), attach(), attach()]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toHaveLength(1);
  });

  it("never lets parallel upload requests together pass the Storage quota", async () => {
    const files = world(TEST_FILE_KINDS, 5 * PHOTO.byteLength);
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const requests = Array.from({ length: 20 }, () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      }),
    );

    const results = await Promise.allSettled(requests);

    const refused = results.filter((result) => result.status === "rejected");
    expect(results.length - refused.length).toBe(4);
    for (const result of refused) {
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        code: "storage_quota_reached",
      });
    }
  });

  it("checks a re-encoded image that grew against the quota, with the other uploads in flight", async () => {
    const rough = await roughTestPhoto();
    // Its size once stored, learnt with no quota.
    const storedSize = (
      await createFilesTestModule({
        memberships: [{ userId: MEMBER.userId, organizationId: "org_1" }],
      }).upload(MEMBER, "product-photo", rough, "image/jpeg")
    ).size;
    expect(storedSize).toBeGreaterThan(rough.byteLength);
    const quota: { bytes: number | null } = { bytes: storedSize };
    const files = world(TEST_FILE_KINDS, () => quota.bytes);

    // Exactly room for it once stored: it fits, its own reservation aside.
    await expect(files.upload(MEMBER, "product-photo", rough, "image/jpeg")).resolves.toMatchObject(
      {
        size: storedSize,
      },
    );

    // Another upload in flight holds its reservation: a grown image no longer fits.
    quota.bytes = 2 * storedSize + PHOTO.byteLength - 1;
    const inFlight = await files.requestUpload({
      actor: OTHER_MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(inFlight.link, PHOTO, "image/jpeg");
    await expect(files.upload(MEMBER, "product-photo", rough, "image/jpeg")).rejects.toMatchObject({
      code: "storage_quota_reached",
    });
    await files.completeUpload({ actor: OTHER_MEMBER, uploadId: inFlight.uploadId });
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      storedSize + PHOTO.byteLength,
    );
  });

  it("holds the File-count cap, Trashed Files included, under parallel requests", async () => {
    const files = world({
      "product-photo": { ...TEST_FILE_KINDS["product-photo"], fileCap: 4 } as never,
    });
    const trashed = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const { db, file } = modules.dbModule;
    // Files has no trash yet: set the state the way it will.
    await db
      .update(file)
      .set({ state: "trashed" })
      .where(sql`${file.id} = ${trashed.id}`);
    const requests = Array.from({ length: 10 }, () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      }),
    );

    const results = await Promise.allSettled(requests);

    const refused = results.filter((result) => result.status === "rejected");
    expect(results.length - refused.length).toBe(3);
    for (const result of refused) {
      expect((result as PromiseRejectedResult).reason).toMatchObject({
        code: "file_count_cap_reached",
      });
    }
  });

  it("holds a member's Storage allowance under parallel requests, leaving other members alone", async () => {
    const files = world(TEST_FILE_KINDS, undefined, ({ userId }) =>
      userId === MEMBER.userId ? 3 * PHOTO.byteLength : null,
    );
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(OTHER_MEMBER, "product-photo", PHOTO, "image/jpeg");
    const request = (actor: typeof MEMBER) =>
      files.requestUpload({
        actor,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });

    const results = await Promise.allSettled(Array.from({ length: 6 }, () => request(MEMBER)));

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(
      results.filter(
        (result) =>
          result.status === "rejected" && result.reason?.code === "storage_allowance_reached",
      ),
    ).toHaveLength(4);
    await expect(request(OTHER_MEMBER)).resolves.toBeDefined();
  });

  it("sweeps an abandoned upload's row and Staged upload, and keeps one still in flight", async () => {
    const files = world();
    const request = () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });
    const abandoned = await request();
    await files.browser.send(abandoned.link, PHOTO);
    files.advance(10 * 60 * 1000 + 1);
    const fresh = await request();
    await files.browser.send(fresh.link, PHOTO);

    expect(await files.sweepStaging()).toEqual({ deletedObjects: 1, removedUploads: 1 });

    await expect(
      files.completeUpload({ actor: MEMBER, uploadId: abandoned.uploadId }),
    ).rejects.toMatchObject({ code: "upload_not_found" });
    await expect(
      files.completeUpload({ actor: MEMBER, uploadId: fresh.uploadId }),
    ).resolves.toMatchObject({ state: "pending" });
  });

  it("reconciles storage with the registry: deletes unknown objects, reports missing bytes", async () => {
    const files = world();
    const kept = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const lost = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const lostKey = `orgs/org_1/product-photo/${lost.id}`;
    await files.storage.remove(lostKey);
    await files.storage.put("orgs/org_1/product-photo/stray", PHOTO);
    files.advance(2 * 60 * 60 * 1000);

    const report = await files.reconcile();

    expect(report).toEqual({
      deletedObjects: [{ storageLocation: "public", key: "orgs/org_1/product-photo/stray" }],
      missingFiles: [{ storageLocation: "public", key: lostKey, fileId: lost.id }],
    });
    expect((await files.storage.list()).map((object) => object.key)).toEqual([
      `orgs/org_1/product-photo/${kept.id}`,
    ]);
  });

  it("notifies the operator once when parallel checks see the threshold passed", async () => {
    const files = world(TEST_FILE_KINDS, undefined, undefined, PHOTO.byteLength);
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    await Promise.all([files.checkStorageAlarm(), files.checkStorageAlarm()]);
    await files.checkStorageAlarm();

    expect(files.notices).toHaveLength(1);
  });

  it("trashes an attached File and restores it with its Attachments", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    await files.trash({ actor: MEMBER, fileId: photo.id });
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([]);
    const restored = await files.restore({ actor: ADMIN, fileId: photo.id });

    expect(restored.state).toBe("attached");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
  });

  it("purges trash past retention and removes Orphaned Files, bytes and rows", async () => {
    const files = world();
    const trashed = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: trashed.id, record: PRODUCT, slot: "photo" });
    await files.detach({ actor: MEMBER, fileId: trashed.id, record: PRODUCT, slot: "photo" });
    files.advance(29 * DAY_MS);
    const orphan = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.advance(DAY_MS + 1);
    const young = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 1 });
    expect(await files.removeOrphanedFiles()).toEqual({ removedFiles: 1 });

    expect((await files.storage.list()).map((object) => object.key)).toEqual([
      `orgs/org_1/product-photo/${young.id}`,
    ]);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(young.size);
    for (const gone of [trashed, orphan]) {
      await expect(files.restore({ actor: ADMIN, fileId: gone.id })).rejects.toMatchObject({
        code: "file_not_found",
      });
    }
  });

  it("never removes an Orphaned File that is being attached at the same moment", async () => {
    const files = world();
    const orphans = [];
    for (let index = 0; index < 10; index++) {
      orphans.push(await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg"));
    }
    files.advance(DAY_MS + 1);

    // Attaches start one after another while the cleanup walks the Files,
    // so some land before it reaches their File and some after.
    const [cleanup, ...attaching] = await Promise.allSettled([
      files.removeOrphanedFiles(),
      ...orphans.map(async (orphan, index) => {
        await new Promise((resolve) => setTimeout(resolve, index * 2));
        return await files.attach({
          actor: MEMBER,
          fileId: orphan.id,
          record: PRODUCT,
          slot: `photo-${index}`,
        });
      }),
    ]);

    // Each File either was attached first and is kept, bytes included, or
    // was removed first and attaching it was refused. Never half of each.
    expect(cleanup.status).toBe("fulfilled");
    const attached = (await files.attachments({ actor: MEMBER, record: PRODUCT })).map(
      ({ file }) => file.id,
    );
    const stored = (await files.storage.list()).map((object) => object.key);
    orphans.forEach((orphan, index) => {
      const result = attaching[index];
      const key = `orgs/org_1/product-photo/${orphan.id}`;
      if (result?.status === "fulfilled") {
        expect(attached).toContain(orphan.id);
        expect(stored).toContain(key);
      } else {
        expect(result?.reason).toMatchObject({ code: "file_not_found" });
        expect(attached).not.toContain(orphan.id);
        expect(stored).not.toContain(key);
      }
    });
    const removed = cleanup.status === "fulfilled" ? cleanup.value.removedFiles : -1;
    expect(removed + attached.length).toBe(orphans.length);
  });

  it("lists an organization's Files by Uploader and cleans up one Uploader's", async () => {
    const files = world();
    const trashed = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const kept = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(OTHER_MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: trashed.id });

    expect(await files.uploaders({ actor: ADMIN })).toEqual([
      {
        uploaderId: MEMBER.userId,
        formerMember: false,
        fileCount: 2,
        totalSize: 2 * PHOTO.byteLength,
      },
      {
        uploaderId: OTHER_MEMBER.userId,
        formerMember: false,
        fileCount: 1,
        totalSize: PHOTO.byteLength,
      },
    ]);
    expect(
      (await files.uploaderFiles({ actor: ADMIN, uploaderId: MEMBER.userId })).files.map(
        (file) => file.id,
      ),
    ).toEqual([kept.id, trashed.id]);

    const purged = await files.purgeUploaderFiles({
      actor: ADMIN,
      uploaderId: MEMBER.userId,
      confirm: true,
    });

    expect(purged).toEqual({ purgedFiles: 1, freedSize: PHOTO.byteLength });
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      2 * PHOTO.byteLength,
    );
  });

  it("trashes a deleted organization's Files, keeps their rows and Attachments, and purges them after retention", async () => {
    const files = world();
    const attached = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: attached.id, record: PRODUCT, slot: "photo" });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const avatar = await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");

    expect(await files.organizationDeleted("org_1")).toEqual({ trashedFiles: 2 });

    const attachments = await files.attachments({ actor: MEMBER, record: PRODUCT });
    expect(attachments.map(({ file }) => [file.id, file.state])).toEqual([
      [attached.id, "trashed"],
    ]);
    expect((await files.resolveLink(avatar.id)).type).toBe("redirect");
    files.advance(30 * DAY_MS + 1);
    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 2 });
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
  });

  it("leaves no registry row naming a deleted user as Uploader, and trashes their own Files", async () => {
    const files = world();
    const { db, file, fileUpload } = modules.dbModule;
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const avatar = await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");
    await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    const outcome = await files.userDeleted(MEMBER.userId);

    expect(outcome).toEqual({
      trashedFiles: 1,
      pseudonyms: [{ organizationId: "org_1", uploaderId: "former-member-1" }],
    });
    const organizationRows = await db
      .select({ id: file.id, uploaderId: file.uploaderId })
      .from(file)
      .where(sql`${file.ownerType} = 'organization'`);
    expect(organizationRows).toEqual([{ id: photo.id, uploaderId: "former-member-1" }]);
    expect(
      await db
        .select()
        .from(fileUpload)
        .where(sql`${fileUpload.uploaderId} = ${MEMBER.userId}`),
    ).toEqual([]);
    await expect(files.resolveLink(avatar.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });

  it("gives Uploaders of one organization deleted at the same moment different pseudonyms", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(OTHER_MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(ADMIN, "product-photo", PHOTO, "image/jpeg");

    await Promise.all(
      [MEMBER, OTHER_MEMBER, ADMIN].map((actor) => files.userDeleted(actor.userId)),
    );

    // This world's memberships are fixed, so the admin still lists them.
    const uploaders = await files.uploaders({ actor: ADMIN });
    expect(uploaders.map((uploader) => uploader.uploaderId).sort()).toEqual([
      "former-member-1",
      "former-member-2",
      "former-member-3",
    ]);
  });

  describe("Storage overage", () => {
    const ORG = { type: "organization" as const, id: "org_1" };

    function overageWorld() {
      const quota: { bytes: number | null } = { bytes: null };
      const files = createFilesTestModule({
        memberships: [
          { userId: MEMBER.userId, organizationId: "org_1" },
          { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
        ],
        records: { product_1: { organizationId: "org_1" } },
        quotaBytes: () => quota.bytes,
        registry: modules.registryModule.createDatabaseFileRegistry(modules.dbModule.db),
        now: new Date(),
      });
      return { files, quota };
    }

    it("concurrent recalculations start one overage and send one start notice", async () => {
      const { files, quota } = overageWorld();
      await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
      quota.bytes = 1;

      const results = await Promise.all(
        Array.from({ length: 5 }, () => files.recalculateOverage({ owner: ORG })),
      );

      expect(new Set(results.map((overage) => overage?.startedAt.getTime())).size).toBe(1);
      expect(files.overageNotices.map((notice) => notice.kind)).toEqual(["started"]);
    });

    it("runs the timeline to day 180: newest trashed, Attachments kept, restore needs room", async () => {
      const { files, quota } = overageWorld();
      const oldest = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
      await files.attach({ actor: MEMBER, fileId: oldest.id, record: PRODUCT, slot: "photo" });
      files.advance(1000);
      const newest = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
      await files.attach({ actor: MEMBER, fileId: newest.id, record: PRODUCT, slot: "gallery" });
      quota.bytes = PHOTO.byteLength;
      await files.recalculateOverage({ owner: ORG });

      files.advance(30 * DAY_MS);
      expect(await files.resolveLink(newest.id)).toEqual({ type: "placeholder" });
      await expect(
        files.detach({ actor: MEMBER, fileId: newest.id, record: PRODUCT, slot: "gallery" }),
      ).rejects.toMatchObject({ code: "storage_read_only" });

      files.advance(149 * DAY_MS);
      await files.stepOverages();
      files.advance(DAY_MS);
      expect(await files.stepOverages()).toEqual({
        started: 0,
        ended: 1,
        notices: 0,
        trashedFiles: 1,
      });

      expect(await files.storageOverage(ORG)).toBeNull();
      expect(await files.storageUsed(ORG)).toBe(PHOTO.byteLength);
      expect((await files.resolveLink(oldest.id)).type).toBe("redirect");
      expect(
        (await files.attachments({ actor: MEMBER, record: PRODUCT })).map((a) => a.slot).sort(),
      ).toEqual(["gallery", "photo"]);
      await expect(files.restore({ actor: ADMIN, fileId: newest.id })).rejects.toMatchObject({
        code: "storage_quota_reached",
      });
      quota.bytes = PHOTO.byteLength * 2;
      expect((await files.restore({ actor: ADMIN, fileId: newest.id })).state).toBe("attached");
    });

    it("draws a second overage's grace from what remains of the allowance", async () => {
      const { files, quota } = overageWorld();
      await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
      quota.bytes = 1;
      await files.recalculateOverage({ owner: ORG });
      files.advance(12 * DAY_MS);
      quota.bytes = null;
      await files.recalculateOverage({ owner: ORG });

      files.advance(DAY_MS);
      quota.bytes = 1;
      const second = await files.recalculateOverage({ owner: ORG });

      expect(second?.readOnlyAt).toEqual(new Date(files.now().getTime() + 18 * DAY_MS));
    });
  });
});
