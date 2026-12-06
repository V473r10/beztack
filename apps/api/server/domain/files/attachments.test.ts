import { describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule } from "./testing";

const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PRODUCT = { type: "test-product", id: "product_1" };

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: MEMBER.userId, organizationId: "org_2" },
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

describe("attaching a Pending File to a record", () => {
  it("makes the File attached, and the record reads it through its Attachment", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const attached = await files.attach({
      actor: MEMBER,
      fileId: photo.id,
      record: PRODUCT,
      slot: "photo",
    });

    expect(attached.state).toBe("attached");
    const attachments = await files.attachments({ actor: MEMBER, record: PRODUCT });
    expect(attachments).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
    // The record reaches the File through its stable link, never a storage URL.
    expect(attachments[0]?.file.path).toBe(`/files/${photo.id}`);
    expect(JSON.stringify(attachments)).not.toContain("memory://");
  });

  it("refuses another File owner's File, even when the record type allows the change", async () => {
    const files = world({
      records: { product_1: { organizationId: "org_1", anyoneMayChange: true } },
    });
    const otherOrganization = { userId: MEMBER.userId, activeOrganizationId: "org_2" };
    const theirs = await files.upload(otherOrganization, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(
      files.attach({ actor: MEMBER, fileId: theirs.id, record: PRODUCT, slot: "photo" }),
    );

    expect(error.code).toBe("file_owner_mismatch");
    expect(error.statusCode).toBe(403);
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([]);
  });

  it("refuses the caller's personal File on an organization's record", async () => {
    const files = world({
      records: { product_1: { organizationId: "org_1", anyoneMayChange: true } },
    });
    const avatar = await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");

    const error = await refusal(
      files.attach({ actor: MEMBER, fileId: avatar.id, record: PRODUCT, slot: "photo" }),
    );

    expect(error.code).toBe("file_owner_mismatch");
  });
});

describe("the record type's change check", () => {
  it("blocks attaching when it refuses", async () => {
    const files = world({ records: { product_1: { organizationId: "org_1", locked: true } } });
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(
      files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" }),
    );

    expect(error.code).toBe("record_access_denied");
    expect(error.statusCode).toBe(403);
  });

  it("blocks removing an Attachment when it refuses", async () => {
    const records = { product_1: { organizationId: "org_1", locked: false } };
    const files = world({ records });
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    records.product_1.locked = true;

    const error = await refusal(
      files.detach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" }),
    );

    expect(error.code).toBe("record_access_denied");
    records.product_1.locked = false;
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
  });

  it("is asked about the caller's Active organization, so another one cannot change the record", async () => {
    const files = world();
    const otherOrganization = { userId: MEMBER.userId, activeOrganizationId: "org_2" };
    const theirs = await files.upload(otherOrganization, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(
      files.attach({ actor: otherOrganization, fileId: theirs.id, record: PRODUCT, slot: "photo" }),
    );

    expect(error.code).toBe("record_access_denied");
  });
});

describe("what the record type's checks are told", () => {
  it("leaves out an Active organization the caller is not a member of", async () => {
    const files = world({ records: { product_3: { organizationId: "org_3" } } });
    const formerMember = { userId: MEMBER.userId, activeOrganizationId: "org_3" };

    const error = await refusal(
      files.attachments({ actor: formerMember, record: { type: "test-product", id: "product_3" } }),
    );

    expect(error.code).toBe("record_access_denied");
  });
});

describe("removing Attachments", () => {
  const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };

  function worldWithAdmin() {
    return world({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
      ],
    });
  }

  it("trashes a replaced File, which can be restored with its Attachment", async () => {
    const files = worldWithAdmin();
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
      { slot: "photo", file: expect.objectContaining({ id: second.id }) },
    ]);
    await expect(files.resolveLink(first.id)).rejects.toMatchObject({ code: "file_not_found" });

    // Undoing the replacement: restore the old File, remove the new one.
    const restored = await files.restore({ actor: ADMIN, fileId: first.id });
    await files.detach({ actor: MEMBER, fileId: second.id, record: PRODUCT, slot: "photo" });

    expect(restored.state).toBe("attached");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: first.id, state: "attached" }) },
    ]);
    expect((await files.resolveLink(first.id)).type).toBe("redirect");
  });

  it("never puts a File back to pending when its last Attachment goes", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    const removed = await files.detach({
      actor: MEMBER,
      fileId: photo.id,
      record: PRODUCT,
      slot: "photo",
    });

    expect(removed.state).toBe("trashed");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([]);
  });

  it("keeps a File with two Attachments attached when one is removed", async () => {
    const files = world({
      records: {
        product_1: { organizationId: "org_1" },
        product_2: { organizationId: "org_1" },
      },
    });
    const other = { type: "test-product", id: "product_2" };
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    await files.attach({ actor: MEMBER, fileId: photo.id, record: other, slot: "photo" });

    const removed = await files.detach({
      actor: MEMBER,
      fileId: photo.id,
      record: PRODUCT,
      slot: "photo",
    });

    expect(removed.state).toBe("attached");
    expect(await files.attachments({ actor: MEMBER, record: other })).toEqual([
      { slot: "photo", file: expect.objectContaining({ id: photo.id, state: "attached" }) },
    ]);
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });
});

describe("restoring a Trashed File", () => {
  it("is refused to a member who is not an Organization admin", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });
    await files.detach({ actor: MEMBER, fileId: photo.id, record: PRODUCT, slot: "photo" });

    const error = await refusal(files.restore({ actor: MEMBER, fileId: photo.id }));

    expect(error.code).toBe("restore_not_allowed");
    expect(error.statusCode).toBe(403);
  });
});
