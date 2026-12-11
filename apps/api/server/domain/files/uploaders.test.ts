import { describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule, testImage } from "./testing";

const ANA = { userId: "user_ana", activeOrganizationId: "org_1" };
const BRUNO = { userId: "user_bruno", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const PHOTO = await testImage("jpeg");
const BIG_PHOTO = await testImage("jpeg", { width: 64, height: 64 });

/** Ana and Bruno upload to org_1; Ana leaves it afterwards when `anaLeaves` is called. */
function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  const memberships = [
    { userId: ANA.userId, organizationId: "org_1" },
    { userId: BRUNO.userId, organizationId: "org_1" },
    { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
  ];
  const files = createFilesTestModule({
    memberships,
    records: { product_1: { organizationId: "org_1" } },
    ...options,
  });
  return {
    files,
    anaLeaves() {
      memberships.splice(
        memberships.findIndex((membership) => membership.userId === ANA.userId),
        1,
      );
    },
  };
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

describe("listing an organization's Files by Uploader", () => {
  it("gives each Uploader's File count and total size, members who left included", async () => {
    const { files, anaLeaves } = world();
    await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    await files.upload(ANA, "product-photo", BIG_PHOTO, "image/jpeg");
    await files.upload(BRUNO, "product-photo", PHOTO, "image/jpeg");
    anaLeaves();

    const uploaders = await files.uploaders({ actor: ADMIN });

    expect(uploaders).toEqual([
      {
        uploaderId: ANA.userId,
        formerMember: true,
        fileCount: 2,
        totalSize: PHOTO.byteLength + BIG_PHOTO.byteLength,
      },
      { uploaderId: BRUNO.userId, formerMember: false, fileCount: 1, totalSize: PHOTO.byteLength },
    ]);
  });

  it("filtered to former members, shows only Uploaders who left", async () => {
    const { files, anaLeaves } = world();
    await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    await files.upload(BRUNO, "product-photo", BIG_PHOTO, "image/jpeg");
    anaLeaves();

    const uploaders = await files.uploaders({ actor: ADMIN, formerMembers: true });

    expect(uploaders.map((uploader) => uploader.uploaderId)).toEqual([ANA.userId]);
  });

  it("counts Trashed Files, which still count toward the Storage quota, and not another owner's", async () => {
    const { files } = world({
      memberships: [
        { userId: ANA.userId, organizationId: "org_1" },
        { userId: ANA.userId, organizationId: "org_2" },
        { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      ],
    });
    const trashed = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: ANA, fileId: trashed.id });
    await files.upload(
      { ...ANA, activeOrganizationId: "org_2" },
      "product-photo",
      PHOTO,
      "image/jpeg",
    );
    await files.upload(ANA, "avatar", PHOTO, "image/jpeg");

    expect(await files.uploaders({ actor: ADMIN })).toEqual([
      { uploaderId: ANA.userId, formerMember: false, fileCount: 1, totalSize: PHOTO.byteLength },
    ]);
  });

  it("is refused to a member who is not an Organization admin", async () => {
    const { files } = world();
    await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.uploaders({ actor: BRUNO }));

    expect(error.code).toBe("organization_admin_required");
    expect(error.statusCode).toBe(403);
  });

  it("needs an Active organization", async () => {
    const { files } = world();

    const error = await refusal(files.uploaders({ actor: { userId: ADMIN.userId } }));

    expect(error.code).toBe("organization_required");
  });
});

describe("one Uploader's Files", () => {
  it("lists them with their count and total size, newest first", async () => {
    const { files, anaLeaves } = world();
    const first = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    files.advance(1000);
    const second = await files.upload(ANA, "product-photo", BIG_PHOTO, "image/jpeg");
    await files.upload(BRUNO, "product-photo", PHOTO, "image/jpeg");
    anaLeaves();

    const listed = await files.uploaderFiles({ actor: ADMIN, uploaderId: ANA.userId });

    expect(listed).toEqual({
      uploaderId: ANA.userId,
      formerMember: true,
      fileCount: 2,
      totalSize: PHOTO.byteLength + BIG_PHOTO.byteLength,
      files: [
        expect.objectContaining({ id: second.id, state: "pending" }),
        expect.objectContaining({ id: first.id, state: "pending" }),
      ],
    });
  });

  it("are listed to Organization admins only", async () => {
    const { files } = world();
    await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.uploaderFiles({ actor: BRUNO, uploaderId: ANA.userId }));

    expect(error.code).toBe("organization_admin_required");
  });
});

describe("cleaning up a former member's Files", () => {
  const PRODUCT = { type: "test-product", id: "product_1" };

  it("trashes all of them in one action, pending and attached, and leaves other Uploaders' alone", async () => {
    const { files, anaLeaves } = world();
    const pending = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    const attached = await files.upload(ANA, "product-photo", BIG_PHOTO, "image/jpeg");
    await files.attach({ actor: ANA, fileId: attached.id, record: PRODUCT, slot: "photo" });
    const brunos = await files.upload(BRUNO, "product-photo", PHOTO, "image/jpeg");
    anaLeaves();

    const outcome = await files.trashUploaderFiles({ actor: ADMIN, uploaderId: ANA.userId });

    expect(outcome).toEqual({ trashedFiles: 2, refused: [] });
    await expect(files.resolveLink(pending.id)).rejects.toMatchObject({ code: "file_not_found" });
    await expect(files.resolveLink(attached.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect(await files.attachments({ actor: BRUNO, record: PRODUCT })).toEqual([]);
    expect((await files.resolveLink(brunos.id)).type).toBe("redirect");
    // Restoring one puts its Attachment back, as for any trashed File.
    await files.restore({ actor: ADMIN, fileId: attached.id });
    expect(await files.attachments({ actor: BRUNO, record: PRODUCT })).toHaveLength(1);
  });

  it("keeps the usual permissions: a File whose record refuses the change stays, and is reported", async () => {
    const records = { product_1: { organizationId: "org_1", locked: false } };
    const { files, anaLeaves } = world({ records });
    const pending = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    const attached = await files.upload(ANA, "product-photo", BIG_PHOTO, "image/jpeg");
    await files.attach({ actor: ANA, fileId: attached.id, record: PRODUCT, slot: "photo" });
    records.product_1.locked = true;
    anaLeaves();

    const outcome = await files.trashUploaderFiles({ actor: ADMIN, uploaderId: ANA.userId });

    expect(outcome).toEqual({
      trashedFiles: 1,
      refused: [{ fileId: attached.id, code: "record_access_denied", message: expect.any(String) }],
    });
    await expect(files.resolveLink(pending.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect((await files.resolveLink(attached.id)).type).toBe("redirect");
  });

  it("is refused to a member who is not an Organization admin, and trashes nothing", async () => {
    const { files } = world();
    const photo = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.trashUploaderFiles({ actor: BRUNO, uploaderId: ANA.userId }));

    expect(error.code).toBe("organization_admin_required");
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });

  it("purges their Trashed Files together after confirming, freeing the space", async () => {
    const { files, anaLeaves } = world();
    const trashed = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    const kept = await files.upload(ANA, "product-photo", BIG_PHOTO, "image/jpeg");
    await files.trash({ actor: ANA, fileId: trashed.id });
    anaLeaves();

    const outcome = await files.purgeUploaderFiles({
      actor: ADMIN,
      uploaderId: ANA.userId,
      confirm: true,
    });

    expect(outcome).toEqual({ purgedFiles: 1, freedSize: PHOTO.byteLength });
    expect(await files.uploaderFiles({ actor: ADMIN, uploaderId: ANA.userId })).toMatchObject({
      fileCount: 1,
      totalSize: BIG_PHOTO.byteLength,
      files: [expect.objectContaining({ id: kept.id })],
    });
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("does not purge without confirmation", async () => {
    const { files } = world();
    const photo = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: ANA, fileId: photo.id });

    const error = await refusal(
      files.purgeUploaderFiles({ actor: ADMIN, uploaderId: ANA.userId, confirm: false }),
    );

    expect(error.code).toBe("purge_confirmation_required");
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(PHOTO.byteLength);
  });

  it("does not purge for a member who is not an Organization admin", async () => {
    const { files } = world();
    const photo = await files.upload(ANA, "product-photo", PHOTO, "image/jpeg");
    await files.trash({ actor: ANA, fileId: photo.id });

    const error = await refusal(
      files.purgeUploaderFiles({ actor: BRUNO, uploaderId: ANA.userId, confirm: true }),
    );

    expect(error.code).toBe("organization_admin_required");
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(PHOTO.byteLength);
  });
});
