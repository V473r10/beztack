import { describe, expect, it } from "vitest";
import { createFilesTestModule, createMemoryFileRegistry, testImage } from "./testing";

const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const ELSEWHERE = { userId: "user_elsewhere", activeOrganizationId: "org_2" };
const PHOTO = await testImage("jpeg");
const PRODUCT = { type: "test-product", id: "product_1" };
const DAY_MS = 24 * 60 * 60 * 1000;

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      { userId: ELSEWHERE.userId, organizationId: "org_2" },
    ],
    records: { product_1: { organizationId: "org_1" } },
    ...options,
  });
}

describe("deleting an organization", () => {
  it("trashes every File it owns, by Beztack, keeping their Attachments", async () => {
    const files = world();
    const attached = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: attached.id, record: PRODUCT, slot: "photo" });
    const pending = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const other = await files.upload(ELSEWHERE, "product-photo", PHOTO, "image/jpeg");

    const outcome = await files.organizationDeleted("org_1");

    expect(outcome).toEqual({ trashedFiles: 2 });
    for (const file of [attached, pending]) {
      await expect(files.resolveLink(file.id)).rejects.toMatchObject({ code: "file_not_found" });
    }
    // The record still names its File: Beztack trashed it, so restoring needs no change.
    const attachments = await files.attachments({ actor: MEMBER, record: PRODUCT });
    expect(attachments.map((attachment) => attachment.file)).toEqual([
      expect.objectContaining({ id: attached.id, state: "trashed" }),
    ]);
    expect((await files.resolveLink(other.id)).type).toBe("redirect");
  });

  it("purges its Files with the daily cleanup once the retention period ends", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.organizationDeleted("org_1");

    files.advance(30 * DAY_MS - 1);
    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 0 });
    // Kept until then, though Files Beztack trashed no longer count toward a quota (ADR 0010).
    expect(await files.storage.list()).toHaveLength(1);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);

    files.advance(2);
    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 1 });
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
    expect(await files.storage.list()).toEqual([]);
  });
});

describe("deleting a user", () => {
  it("trashes every File they own, by Beztack, and purges them when retention ends", async () => {
    const files = world();
    const avatar = await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");
    const othersAvatar = await files.upload(ELSEWHERE, "avatar", PHOTO, "image/jpeg");

    const outcome = await files.userDeleted(MEMBER.userId);

    expect(outcome.trashedFiles).toBe(1);
    await expect(files.resolveLink(avatar.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect((await files.resolveLink(othersAvatar.id)).type).toBe("redirect");
    files.advance(30 * DAY_MS + 1);
    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 1 });
    expect(await files.storageUsed({ type: "user", id: MEMBER.userId })).toBe(0);
  });

  it("replaces them as Uploader with one pseudonym per organization, and the Files stay", async () => {
    const memberships = [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: MEMBER.userId, organizationId: "org_2" },
      { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      { userId: ELSEWHERE.userId, organizationId: "org_2", role: "admin" },
    ];
    const files = world({ memberships });
    const first = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: first.id, record: PRODUCT, slot: "photo" });
    const second = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const inOrg2 = await files.upload(
      { ...MEMBER, activeOrganizationId: "org_2" },
      "product-photo",
      PHOTO,
      "image/jpeg",
    );
    const admins = await files.upload(ADMIN, "product-photo", PHOTO, "image/jpeg");
    // Better Auth deletes the user's memberships with the user.
    memberships.splice(0, 2);

    const outcome = await files.userDeleted(MEMBER.userId);

    expect(outcome.trashedFiles).toBe(0);
    expect(await files.uploaders({ actor: ADMIN })).toEqual([
      {
        uploaderId: "former-member-1",
        formerMember: true,
        fileCount: 2,
        totalSize: 2 * PHOTO.byteLength,
      },
      { uploaderId: ADMIN.userId, formerMember: false, fileCount: 1, totalSize: PHOTO.byteLength },
    ]);
    const org2Admin = { userId: ELSEWHERE.userId, activeOrganizationId: "org_2" };
    expect(await files.uploaders({ actor: org2Admin, formerMembers: true })).toEqual([
      expect.objectContaining({ uploaderId: "former-member-1", fileCount: 1 }),
    ]);
    // The Files stay with their organization, served and attached as before.
    for (const file of [first, second, inOrg2, admins]) {
      expect((await files.resolveLink(file.id)).type).toBe("redirect");
    }
    const listed = await files.uploaderFiles({ actor: ADMIN, uploaderId: "former-member-1" });
    expect(listed.files.map((file) => [file.id, file.state])).toEqual([
      [second.id, "pending"],
      [first.id, "attached"],
    ]);
  });

  it("numbers each later deleted Uploader in an organization after the ones before", async () => {
    const ana = { userId: "user_ana", activeOrganizationId: "org_1" };
    const bruno = { userId: "user_bruno", activeOrganizationId: "org_1" };
    const memberships = [
      { userId: ana.userId, organizationId: "org_1" },
      { userId: bruno.userId, organizationId: "org_1" },
      { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
    ];
    const files = world({ memberships });
    await files.upload(ana, "product-photo", PHOTO, "image/jpeg");
    await files.upload(bruno, "product-photo", PHOTO, "image/jpeg");
    memberships.splice(0, 2);

    await files.userDeleted(ana.userId);
    await files.userDeleted(bruno.userId);

    const uploaders = await files.uploaders({ actor: ADMIN, formerMembers: true });
    expect(uploaders.map((uploader) => uploader.uploaderId)).toEqual([
      "former-member-1",
      "former-member-2",
    ]);
  });

  it("leaves no upload or File of an organization naming them", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ registry });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    // An upload still in flight when the user goes.
    await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    await files.userDeleted(MEMBER.userId);

    expect(registry.uploads.filter((row) => row.uploaderId === MEMBER.userId)).toEqual([]);
    expect(registry.files.filter((row) => row.uploaderId === MEMBER.userId)).toEqual([]);
  });
});
