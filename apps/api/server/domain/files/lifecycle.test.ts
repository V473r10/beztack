import { describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule, testImage } from "./testing";

const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const OTHER_MEMBER = { userId: "user_other", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const PHOTO = await testImage("jpeg");
const PRODUCT = { type: "test-product", id: "product_1" };

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: OTHER_MEMBER.userId, organizationId: "org_1" },
      { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
    ],
    records: { product_1: { organizationId: "org_1" } },
    ...options,
  });
}

async function refusal(promise: Promise<unknown>): Promise<FilesError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FilesError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a refusal");
}

describe("trashing a Pending File", () => {
  it("by its Uploader stops serving it: its link answers unavailable", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const trashed = await files.trash({ actor: MEMBER, fileId: photo.id });

    expect(trashed.state).toBe("trashed");
    await expect(files.resolveLink(photo.id)).rejects.toMatchObject({ code: "file_not_found" });
  });

  it("by an Organization admin of its owner", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const trashed = await files.trash({ actor: ADMIN, fileId: photo.id });

    expect(trashed.state).toBe("trashed");
  });

  it("is refused to another member, and the File stays served", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.trash({ actor: OTHER_MEMBER, fileId: photo.id }));

    expect(error.code).toBe("trash_not_allowed");
    expect(error.statusCode).toBe(403);
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });

  it("is refused to its Uploader once they are no longer a member", async () => {
    const memberships = [{ userId: MEMBER.userId, organizationId: "org_1" }];
    const files = world({ memberships });
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    memberships.length = 0;

    const error = await refusal(files.trash({ actor: MEMBER, fileId: photo.id }));

    expect(error.code).toBe("trash_not_allowed");
  });
});

describe("trashing an attached File", () => {
  it("needs the change check of its records, and restoring brings its Attachments back", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    const trashed = await files.trash({ actor: OTHER_MEMBER, fileId: photo.id });

    expect(trashed.state).toBe("trashed");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([]);
    await expect(files.resolveLink(photo.id)).rejects.toMatchObject({ code: "file_not_found" });

    const restored = await files.restore({ actor: ADMIN, fileId: photo.id });

    expect(restored.state).toBe("attached");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });

  it("is refused when one of its records refuses the change, and changes nothing", async () => {
    const records = {
      product_1: { organizationId: "org_1" },
      product_2: { organizationId: "org_1", locked: false },
    };
    const files = world({ records });
    const other = { type: "test-product", id: "product_2" };
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    await files.attach({ actor: MEMBER, fileId: photo.id, record: other, slot: "photo" });
    records.product_2.locked = true;

    const error = await refusal(files.trash({ actor: MEMBER, fileId: photo.id }));

    expect(error.code).toBe("record_access_denied");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
  });

  it("is refused from another File owner's context, even when its records allow the change", async () => {
    const files = world({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: MEMBER.userId, organizationId: "org_2" },
      ],
      records: { product_1: { organizationId: "org_1", anyoneMayChange: true } },
    });
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    const elsewhere = { userId: MEMBER.userId, activeOrganizationId: "org_2" };

    const error = await refusal(files.trash({ actor: elsewhere, fileId: photo.id }));

    expect(error.code).toBe("file_owner_mismatch");
  });
});

describe("purging a Trashed File", () => {
  const ORG_1 = { type: "organization" as const, id: "org_1" };

  async function trashedPhoto(files: ReturnType<typeof world>) {
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: photo.id });
    return photo;
  }

  it("by an Organization admin who confirms removes its bytes, and it stops counting", async () => {
    const files = world();
    const photo = await trashedPhoto(files);
    expect(await files.storageUsed(ORG_1)).toBe(photo.size);

    await files.purge({ actor: ADMIN, fileId: photo.id, confirm: true });

    expect(await files.storage.list()).toEqual([]);
    expect(await files.storageUsed(ORG_1)).toBe(0);
    await expect(files.resolveLink(photo.id)).rejects.toMatchObject({ code: "file_not_found" });
    await expect(files.restore({ actor: ADMIN, fileId: photo.id })).rejects.toMatchObject({
      code: "file_not_found",
    });
  });

  it("needs an explicit confirmation", async () => {
    const files = world();
    const photo = await trashedPhoto(files);

    const error = await refusal(files.purge({ actor: ADMIN, fileId: photo.id, confirm: false }));

    expect(error.code).toBe("purge_confirmation_required");
    expect(error.statusCode).toBe(400);
    expect(await files.storageUsed(ORG_1)).toBe(photo.size);
  });

  it("is refused to a member who is not an Organization admin, even its Uploader", async () => {
    const files = world();
    const photo = await trashedPhoto(files);

    const error = await refusal(files.purge({ actor: MEMBER, fileId: photo.id, confirm: true }));

    expect(error.code).toBe("purge_not_allowed");
    expect(error.statusCode).toBe(403);
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("lets a user purge their own Trashed Files, and nobody else's", async () => {
    const files = world();
    const avatar = await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: avatar.id });

    const error = await refusal(files.purge({ actor: ADMIN, fileId: avatar.id, confirm: true }));
    await files.purge({ actor: MEMBER, fileId: avatar.id, confirm: true });

    expect(error.code).toBe("purge_not_allowed");
    expect(await files.storageUsed({ type: "user", id: MEMBER.userId })).toBe(0);
  });

  it("refuses a File that is not in the trash", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.purge({ actor: ADMIN, fileId: photo.id, confirm: true }));

    expect(error.code).toBe("file_not_found");
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;

describe("the daily purge of expired trash", () => {
  it("purges a File trashed more than 30 days ago, bytes and row", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: photo.id });

    files.advance(30 * DAY_MS + 1);
    const report = await files.purgeExpiredTrash();

    expect(report).toEqual({ purgedFiles: 1 });
    expect(await files.storage.list()).toEqual([]);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
    await expect(files.restore({ actor: ADMIN, fileId: photo.id })).rejects.toMatchObject({
      code: "file_not_found",
    });
  });

  it("keeps a File still within retention, which can be restored", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: photo.id });

    files.advance(30 * DAY_MS);
    const report = await files.purgeExpiredTrash();

    expect(report).toEqual({ purgedFiles: 0 });
    expect((await files.restore({ actor: ADMIN, fileId: photo.id })).state).toBe("pending");
  });

  it("counts retention from when the File was trashed, not uploaded", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    files.advance(40 * DAY_MS);
    await files.detach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    files.advance(DAY_MS);
    await files.purgeExpiredTrash();

    expect((await files.restore({ actor: ADMIN, fileId: photo.id })).state).toBe("attached");
  });
});

describe("the daily removal of Orphaned Files", () => {
  it("removes a Pending File older than 24 hours, bytes and row", async () => {
    const files = world();
    const orphan = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    files.advance(DAY_MS + 1);
    const report = await files.removeOrphanedFiles();

    expect(report).toEqual({ removedFiles: 1 });
    expect(await files.storage.list()).toEqual([]);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
    await expect(files.resolveLink(orphan.id)).rejects.toMatchObject({ code: "file_not_found" });
  });

  it("keeps a younger Pending File and an attached one", async () => {
    const files = world();
    const attached = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: attached.id, record: PRODUCT, slot: "photo" });
    files.advance(DAY_MS);
    const young = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    files.advance(DAY_MS - 1);
    const report = await files.removeOrphanedFiles();

    expect(report).toEqual({ removedFiles: 0 });
    expect((await files.resolveLink(attached.id)).type).toBe("redirect");
    expect((await files.resolveLink(young.id)).type).toBe("redirect");
  });

  it("gives a Pending File restored from the trash a new 24 hours", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: MEMBER, fileId: photo.id });
    files.advance(2 * DAY_MS);
    await files.restore({ actor: ADMIN, fileId: photo.id });

    files.advance(DAY_MS - 1);
    expect(await files.removeOrphanedFiles()).toEqual({ removedFiles: 0 });
    files.advance(2);
    expect(await files.removeOrphanedFiles()).toEqual({ removedFiles: 1 });
  });
});
