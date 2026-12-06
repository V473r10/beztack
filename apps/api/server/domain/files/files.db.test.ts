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
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule, TEST_FILE_KINDS } from "./testing";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the Files tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../../packages/db/drizzle");
const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const PRODUCT = { type: "test-product", id: "product_1" };
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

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
    const { db, file, fileUpload } = modules.dbModule;
    await db.delete(file);
    await db.delete(fileUpload);
  });

  function world(kinds = TEST_FILE_KINDS) {
    return createFilesTestModule({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      ],
      records: { product_1: { organizationId: "org_1" } },
      kinds,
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
      size: PHOTO.byteLength,
    });
    const [stored] = await files.storage.list();
    expect(stored?.key).toMatch(/^orgs\/org_1\/product-photo\//);
    expect(await files.resolveLink(file.id)).toEqual({
      type: "redirect",
      url: `memory://${stored?.key}`,
    });
  });

  it("sums a File owner's stored bytes as a number, leaving out purged Files", async () => {
    const files = world();
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);

    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const purged = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const { db, file } = modules.dbModule;
    // Files has no purge yet: set the state the way it will.
    await db
      .update(file)
      .set({ state: "purged" })
      .where(sql`${file.id} = ${purged.id}`);

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      2 * PHOTO.byteLength,
    );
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

  it("records one Attachment when the same File is attached to one slot in parallel", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const attach = () =>
      files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    const results = await Promise.allSettled([attach(), attach(), attach()]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toHaveLength(1);
  });
});
