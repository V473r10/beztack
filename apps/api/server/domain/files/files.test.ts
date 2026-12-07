import { createHash } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { FilesError } from "./contract";
import {
  createFilesTestModule,
  createMemoryFileRegistry,
  roughTestPhoto,
  testImage,
} from "./testing";

const MB = 1024 * 1024;
const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const PHOTO = await testImage("jpeg");
const AVATAR = await testImage("png");

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: MEMBER.userId, organizationId: "org_2" },
    ],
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

describe("uploading a Public File", () => {
  it("ends with a Pending File whose bytes sit under the File owner's prefix", async () => {
    const files = world();

    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO);
    const file = await files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });

    expect(file).toMatchObject({
      kind: "product-photo",
      owner: { type: "organization", id: "org_1" },
      uploaderId: MEMBER.userId,
      type: "image/jpeg",
      state: "pending",
      path: `/files/${file.id}`,
    });
    const stored = await files.storage.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.key).toMatch(/^orgs\/org_1\//);
    expect((await files.storage.bytes(stored[0]?.key ?? "")).byteLength).toBe(file.size);
  });

  it("signs a link to the staging key only, expiring in about five minutes", async () => {
    const files = world();

    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    expect(upload.link.url).toContain(`staging/${upload.uploadId}`);
    expect(upload.expiresAt.getTime() - files.now().getTime()).toBe(5 * 60 * 1000);
  });

  it("redirects /files/<id> to the stored bytes", async () => {
    const files = world();
    const file = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const link = await files.resolveLink(file.id);

    expect(link.type).toBe("redirect");
    const [stored] = await files.storage.list();
    expect(link).toEqual({ type: "redirect", url: `memory://${stored?.key}` });
  });
});

describe("refusing an upload before any bytes are sent", () => {
  it("refuses an oversized file with a message naming the limit", async () => {
    const files = world();

    const error = await refusal(
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: 6 * MB,
        type: "image/png",
      }),
    );

    expect(error.code).toBe("file_too_large");
    expect(error.statusCode).toBe(413);
    expect(error.message).toBe("Product photos can be up to 5 MB; this file is 6 MB.");
    expect(await files.storage.list()).toEqual([]);
  });

  it("refuses a wrongly typed file with a message naming the accepted types", async () => {
    const files = world();

    const error = await refusal(
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: 100,
        type: "image/svg+xml",
      }),
    );

    expect(error.code).toBe("type_not_allowed");
    expect(error.message).toBe(
      "Product photos must be image/jpeg, image/png or image/webp; this file is image/svg+xml.",
    );
  });

  it("refuses an empty file and an unknown kind", async () => {
    const files = world();

    expect(
      await refusal(
        files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 0, type: "image/png" }),
      ),
    ).toMatchObject({ code: "invalid_size" });
    expect(
      await refusal(files.requestUpload({ actor: MEMBER, kind: "toString", size: 1, type: "x" })),
    ).toMatchObject({ code: "unknown_file_kind" });
  });
});

describe("the File owner", () => {
  it("refuses an organization-owned kind with organization_required without an Active organization", async () => {
    const files = world();

    const error = await refusal(
      files.requestUpload({
        actor: { userId: MEMBER.userId, activeOrganizationId: null },
        kind: "product-photo",
        size: 100,
        type: "image/png",
      }),
    );

    expect(error).toMatchObject({ code: "organization_required", statusCode: 409 });
  });

  it("refuses an Active organization the caller is not a member of", async () => {
    const files = world();

    const error = await refusal(
      files.requestUpload({
        actor: { userId: MEMBER.userId, activeOrganizationId: "org_other" },
        kind: "product-photo",
        size: 100,
        type: "image/png",
      }),
    );

    expect(error).toMatchObject({ code: "not_a_member", statusCode: 403 });
  });

  it("puts a user-owned kind under the user's prefix, with no organization needed", async () => {
    const files = world();

    const file = await files.upload(
      { userId: MEMBER.userId, activeOrganizationId: null },
      "avatar",
      PHOTO,
      "image/jpeg",
    );

    expect(file.owner).toEqual({ type: "user", id: MEMBER.userId });
    const [stored] = await files.storage.list();
    expect(stored?.key).toMatch(/^users\/user_member\//);
  });

  it("keeps the owner fixed when the link was signed, even if the Active organization changes", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO);

    const file = await files.completeUpload({
      actor: { ...MEMBER, activeOrganizationId: "org_2" },
      uploadId: upload.uploadId,
    });

    expect(file.owner).toEqual({ type: "organization", id: "org_1" });
    const [stored] = await files.storage.list();
    expect(stored?.key).toMatch(/^orgs\/org_1\//);
  });
});

describe("the Pending File cap", () => {
  const SMALL_CAP = {
    "product-photo": {
      label: "Product photos",
      owner: "organization" as const,
      visibility: "public" as const,
      storage: "public",
      maxSize: MB,
      types: ["image/jpeg"],
      pendingCap: 2,
    },
  };

  it("refuses the 51st Pending File of one owner and kind by default", async () => {
    const files = world();
    for (let index = 0; index < 50; index += 1) {
      await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    }

    const error = await refusal(
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 8, type: "image/jpeg" }),
    );

    expect(error.code).toBe("pending_file_cap_reached");
    expect(error.message).toContain("50 product photos");
  });

  it("counts uploads still in flight, so parallel requests cannot all pass", async () => {
    const files = world({ kinds: SMALL_CAP });
    const request = () =>
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 8, type: "image/jpeg" });

    const results = await Promise.allSettled([request(), request(), request()]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
  });

  it("frees an abandoned upload's place once its completion window closes", async () => {
    const files = world({ kinds: SMALL_CAP });
    const request = () =>
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 8, type: "image/jpeg" });
    await request();
    await request();

    files.advance(10 * 60 * 1000 + 1);

    await expect(request()).resolves.toMatchObject({ uploadId: expect.any(String) });
  });

  it("counts each owner and kind apart", async () => {
    const files = world({ kinds: SMALL_CAP });
    const request = (actor: typeof MEMBER) =>
      files.requestUpload({ actor, kind: "product-photo", size: 8, type: "image/jpeg" });
    await request(MEMBER);
    await request(MEMBER);

    await expect(request({ ...MEMBER, activeOrganizationId: "org_2" })).resolves.toBeDefined();
  });
});

describe("completing an upload", () => {
  async function sent(files: ReturnType<typeof world>, bytes = PHOTO) {
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, bytes);
    return upload;
  }

  it("refuses a second completion of the same upload id, also in parallel", async () => {
    const files = world();
    const upload = await sent(files);
    const complete = () => files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });

    const results = await Promise.allSettled([complete(), complete()]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await refusal(complete())).toMatchObject({ code: "upload_already_completed" });
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("deletes the staging object, so writing to the link afterwards cannot change the File", async () => {
    const files = world();
    const upload = await sent(files);
    const file = await files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });
    const link = await files.resolveLink(file.id);
    const finalKey = link.type === "redirect" ? link.url.replace("memory://", "") : "";
    const promoted = await files.storage.bytes(finalKey);

    await files.browser.send(upload.link, new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]));

    expect(finalKey).not.toContain("staging/");
    expect(await files.storage.bytes(finalKey)).toEqual(promoted);
  });

  it("never links the browser to the final key", async () => {
    const files = world();
    const upload = await sent(files);
    const file = await files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });

    const [stored] = await files.storage.list();

    expect(upload.link.url).not.toContain(stored?.key ?? "");
    expect(JSON.stringify(file)).not.toContain(stored?.key ?? "");
  });

  it("refuses a Staged upload whose size differs from the declared one, and drops it", async () => {
    const files = world();
    const upload = await sent(files, new Uint8Array(PHOTO.byteLength + 1));

    const error = await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }));

    expect(error.code).toBe("staged_upload_mismatch");
    expect(await files.storage.list()).toEqual([]);
    expect(
      await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId })),
    ).toMatchObject({ code: "upload_already_completed" });
  });

  it("refuses a Staged upload whose type differs from the declared one", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO, "text/html");

    const error = await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }));

    expect(error.code).toBe("staged_upload_mismatch");
  });

  it("waits for the bytes: completing before they arrive can be retried", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    expect(
      await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId })),
    ).toMatchObject({ code: "staged_upload_missing" });
    await files.browser.send(upload.link, PHOTO);
    await expect(
      files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }),
    ).resolves.toMatchObject({ state: "pending" });
  });

  it("lets only the Uploader complete", async () => {
    const files = world({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: "user_colleague", organizationId: "org_1" },
      ],
    });
    const upload = await sent(files);

    const error = await refusal(
      files.completeUpload({
        actor: { userId: "user_colleague", activeOrganizationId: "org_1" },
        uploadId: upload.uploadId,
      }),
    );

    expect(error.code).toBe("upload_not_found");
  });

  it("refuses an upload whose completion window closed", async () => {
    const files = world();
    const upload = await sent(files);

    files.advance(10 * 60 * 1000 + 1);

    expect(
      await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId })),
    ).toMatchObject({ code: "upload_expired" });
  });
});

describe("relayed uploads, for backends that sign no links", () => {
  it("writes the bytes to staging and completes like a signed upload", async () => {
    const files = world({ directUpload: false });

    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    expect(upload.link).toEqual({
      method: "PUT",
      url: `http://api.test/api/files/uploads/${upload.uploadId}`,
      headers: { "Content-Type": "image/jpeg" },
    });
    await files.browser.send(upload.link, PHOTO);
    const file = await files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });

    const [stored] = await files.storage.list();
    expect(stored?.key).toMatch(/^orgs\/org_1\//);
    expect(file.size).toBe(stored?.size);
  });

  it("writes a staging key once, and never after completion or expiry", async () => {
    const files = world({ directUpload: false });
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO);

    expect(await refusal(files.browser.send(upload.link, PHOTO))).toMatchObject({
      code: "upload_already_sent",
    });
    await files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId });
    expect(await refusal(files.browser.send(upload.link, PHOTO))).toMatchObject({
      code: "upload_already_completed",
    });

    const late = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    files.advance(5 * 60 * 1000 + 1);
    expect(await refusal(files.browser.send(late.link, PHOTO))).toMatchObject({
      code: "upload_expired",
    });
  });

  it("refuses bytes larger than declared or of another type", async () => {
    const files = world({ directUpload: false });
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    expect(
      await refusal(files.browser.send(upload.link, new Uint8Array(PHOTO.byteLength + 1))),
    ).toMatchObject({ code: "staged_upload_mismatch" });
    expect(await refusal(files.browser.send(upload.link, PHOTO, "image/png"))).toMatchObject({
      code: "staged_upload_mismatch",
    });
  });

  it("is refused for a backend that signs its own links", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    const readBody = vi.fn(async () => PHOTO);

    expect(
      await refusal(
        files.writeStagedUpload({
          uploadId: upload.uploadId,
          size: PHOTO.byteLength,
          type: "image/jpeg",
          readBody,
        }),
      ),
    ).toMatchObject({ code: "upload_not_relayed" });
    expect(readBody).not.toHaveBeenCalled();
  });

  it("refuses before reading a body longer than declared, or for an unknown upload", async () => {
    const files = world({ directUpload: false });
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    const readBody = vi.fn(async () => new Uint8Array(10 * MB));

    expect(
      await refusal(
        files.writeStagedUpload({
          uploadId: upload.uploadId,
          size: 10 * MB,
          type: "image/jpeg",
          readBody,
        }),
      ),
    ).toMatchObject({ code: "staged_upload_mismatch" });
    expect(
      await refusal(
        files.writeStagedUpload({ uploadId: "missing", size: 8, type: "image/jpeg", readBody }),
      ),
    ).toMatchObject({ code: "upload_not_found" });
    expect(readBody).not.toHaveBeenCalled();
  });

  it("refuses a body whose real length differs from the declared one", async () => {
    const files = world({ directUpload: false });
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    expect(
      await refusal(
        files.writeStagedUpload({
          uploadId: upload.uploadId,
          size: PHOTO.byteLength,
          type: "image/jpeg",
          readBody: async () => new Uint8Array(PHOTO.byteLength + 1),
        }),
      ),
    ).toMatchObject({ code: "staged_upload_mismatch" });
    expect(await files.storage.list()).toEqual([]);
  });
});

describe("the stable link", () => {
  it("answers file_not_found for an unknown File", async () => {
    const files = world();

    expect(await refusal(files.resolveLink("missing"))).toMatchObject({
      code: "file_not_found",
      statusCode: 404,
    });
  });
});

describe("a File owner's storage usage", () => {
  it("is zero before the File owner has Files", async () => {
    const files = world();

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
  });

  it("sums the sizes of the File owner's Files only", async () => {
    const files = world();
    const first = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const second = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(
      { ...MEMBER, activeOrganizationId: "org_2" },
      "product-photo",
      PHOTO,
      "image/jpeg",
    );
    const avatar = await files.upload(MEMBER, "avatar", AVATAR, "image/png");

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      first.size + second.size,
    );
    expect(await files.storageUsed({ type: "user", id: MEMBER.userId })).toBe(avatar.size);
  });

  it("counts Trashed Files until they are purged", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ registry });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    // Files has no trash or purge yet: set the states the way they will.
    const [trashed, purged] = registry.files;
    if (!(trashed && purged)) {
      throw new Error("expected two Files");
    }
    trashed.state = "trashed";
    purged.state = "purged";

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(trashed.size);
  });

  it("does not count uploads that were never completed", async () => {
    const files = world();
    await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
  });
});

describe("inspecting bytes during promotion", () => {
  const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

  it("refuses a file whose content does not match its declared type, and drops it", async () => {
    const files = world();
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: HTML.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, HTML);

    const error = await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }));

    expect(error).toMatchObject({ code: "content_mismatch", statusCode: 415 });
    expect(error.message).toBe(
      "This file is not really image/jpeg: its content is of an unknown type.",
    );
    expect(await files.storage.list()).toEqual([]);
    expect(
      await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId })),
    ).toMatchObject({ code: "upload_already_completed" });
  });

  it("stores a phone photo without its location metadata, as the same image", async () => {
    const files = world();
    const photo = await testImage("jpeg", { gps: true, width: 24, height: 12 });
    expect((await sharp(photo).metadata()).exif).toBeDefined();

    await files.upload(MEMBER, "product-photo", photo, "image/jpeg");

    const [stored] = await files.storage.list();
    const bytes = await files.storage.bytes(stored?.key ?? "");
    const metadata = await sharp(bytes).metadata();
    expect(metadata).toMatchObject({ format: "jpeg", width: 24, height: 12 });
    expect(metadata.exif).toBeUndefined();
    const { channels } = await sharp(bytes).stats();
    // The fixture is a flat red: r 200, g 40, b 40.
    expect(channels.map((channel) => Math.round(channel.mean / 10))).toEqual([20, 4, 4]);
  });

  it("records the real size, hash and type of the stored bytes, not the browser's claims", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ registry });
    const photo = await testImage("jpeg", { gps: true });

    const file = await files.upload(MEMBER, "product-photo", photo, "image/jpeg");

    const [stored] = await files.storage.list();
    const bytes = await files.storage.bytes(stored?.key ?? "");
    expect(bytes.byteLength).not.toBe(photo.byteLength);
    const expected = {
      size: bytes.byteLength,
      contentType: "image/jpeg",
      hash: createHash("sha256").update(bytes).digest("hex"),
    };
    expect(await registry.findFile(file.id)).toMatchObject(expected);
    expect(file).toMatchObject({ size: expected.size, type: "image/jpeg", hash: expected.hash });
  });

  const SVG = new TextEncoder().encode(
    [
      '<?xml version="1.0"?>',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)">',
      "<script>alert(2)</script>",
      '<a href="javascript:alert(3)"><circle cx="5" cy="5" r="4" fill="red"/></a>',
      "</svg>",
    ].join(""),
  );

  it("refuses an SVG in a default kind, even renamed as another image", async () => {
    const files = world();
    expect(
      await refusal(
        files.requestUpload({
          actor: MEMBER,
          kind: "product-photo",
          size: SVG.byteLength,
          type: "image/svg+xml",
        }),
      ),
    ).toMatchObject({ code: "type_not_allowed" });

    const error = await refusal(files.upload(MEMBER, "product-photo", SVG, "image/png"));

    expect(error.code).toBe("content_mismatch");
    expect(await files.storage.list()).toEqual([]);
  });

  it("stores an SVG sanitized, without scripts, for a kind that allows it", async () => {
    const files = world({
      kinds: {
        logo: {
          label: "Logos",
          owner: "organization",
          visibility: "public",
          storage: "public",
          maxSize: MB,
          types: ["image/svg+xml"],
        },
      },
    });

    const file = await files.upload(MEMBER, "logo", SVG, "image/svg+xml");

    const [stored] = await files.storage.list();
    const text = new TextDecoder().decode(await files.storage.bytes(stored?.key ?? ""));
    expect(file).toMatchObject({ type: "image/svg+xml", size: stored?.size });
    expect(text).toContain("<circle");
    expect(text).not.toMatch(/script|onload|javascript:/i);
  });

  const NOT_INSPECTED = {
    "price-list": {
      label: "Price lists",
      owner: "organization" as const,
      visibility: "public" as const,
      storage: "public",
      maxSize: MB,
      types: ["text/csv"],
    },
  };
  const CSV = new TextEncoder().encode("name,price\nmilanesa,420\n");

  it("promotes a kind without inspection by a copy of the exact bytes, with no hash", async () => {
    const files = world({ kinds: NOT_INSPECTED });

    const file = await files.upload(MEMBER, "price-list", CSV, "text/csv");

    const [stored] = await files.storage.list();
    expect(await files.storage.bytes(stored?.key ?? "")).toEqual(CSV);
    expect(file).toMatchObject({ size: CSV.byteLength, type: "text/csv", hash: null });
  });

  it("inspects a kind that turns inspection on, and every document kind", async () => {
    const files = world({
      kinds: {
        archive: {
          ...NOT_INSPECTED["price-list"],
          label: "Archives",
          types: ["application/zip"],
          inspect: true,
        },
        invoice: {
          ...NOT_INSPECTED["price-list"],
          label: "Invoices",
          types: ["application/pdf"],
          inspect: false,
        },
      },
    });

    expect(await refusal(files.upload(MEMBER, "archive", CSV, "application/zip"))).toMatchObject({
      code: "content_mismatch",
    });
    expect(await refusal(files.upload(MEMBER, "invoice", CSV, "application/pdf"))).toMatchObject({
      code: "content_mismatch",
    });
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    await expect(files.upload(MEMBER, "invoice", pdf, "application/pdf")).resolves.toMatchObject({
      type: "application/pdf",
      size: pdf.byteLength,
      hash: createHash("sha256").update(pdf).digest("hex"),
    });
  });

  it.each(["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"])(
    "accepts a legacy Office document declared as %s, keeping that type",
    async (type) => {
      // .doc, .xls and .ppt share one container format, detected as application/x-cfb.
      const legacyOffice = new Uint8Array(1024);
      legacyOffice.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      const files = world({
        kinds: {
          "office-document": {
            ...NOT_INSPECTED["price-list"],
            label: "Office documents",
            types: [type],
          },
        },
      });

      await expect(
        files.upload(MEMBER, "office-document", legacyOffice, type),
      ).resolves.toMatchObject({ type, size: legacyOffice.byteLength });
      const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
      expect(await refusal(files.upload(MEMBER, "office-document", pdf, type))).toMatchObject({
        code: "content_mismatch",
      });
    },
  );
});

describe("the Storage quota", () => {
  it("refuses a completion whose re-encoded image no longer fits, so uploads never start an overage", async () => {
    const rough = await roughTestPhoto();
    const files = world({ quotaBytes: () => PHOTO.byteLength + rough.byteLength });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(files.upload(MEMBER, "product-photo", rough, "image/jpeg"));

    expect(error).toMatchObject({ code: "storage_quota_reached", statusCode: 409 });
    expect(error.message).toMatch(/^There are .+ of storage left; this file is .+ once stored\./);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(PHOTO.byteLength);
    expect(await files.storage.list()).toHaveLength(1);
    expect(await files.storageOverage({ type: "organization", id: "org_1" })).toBeNull();
  });

  it("keeps a re-encoded image that grew while it still fits", async () => {
    const rough = await roughTestPhoto();
    const files = world({ quotaBytes: () => 10 * rough.byteLength });

    const file = await files.upload(MEMBER, "product-photo", rough, "image/jpeg");

    expect(file.size).toBeGreaterThan(rough.byteLength);
  });

  it("refuses an upload that would pass the quota before any bytes are sent, naming the room left", async () => {
    const files = world({ quotaBytes: () => PHOTO.byteLength + 20 });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    const error = await refusal(
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 21, type: "image/jpeg" }),
    );

    expect(error.code).toBe("storage_quota_reached");
    expect(error.message).toBe(
      "There are 20 bytes of storage left; this file is 21 bytes. Free up space or upgrade to upload it.",
    );
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("counts the declared size of uploads in flight, so parallel requests cannot together pass it", async () => {
    const files = world({ quotaBytes: () => 3 * PHOTO.byteLength });
    const request = () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });

    const results = await Promise.allSettled([request(), request(), request(), request()]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(3);
  });

  it("stops counting a reservation once its completion window closes", async () => {
    const files = world({ quotaBytes: () => PHOTO.byteLength });
    const request = () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });
    await request();
    expect((await refusal(request())).code).toBe("storage_quota_reached");

    files.advance(10 * 60 * 1000 + 1);

    await expect(request()).resolves.toMatchObject({ uploadId: expect.any(String) });
  });

  it("counts Trashed Files until they are purged", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ registry, quotaBytes: () => 2 * PHOTO.byteLength });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const [first] = registry.files;
    if (!first) {
      throw new Error("expected a File");
    }
    // Files has no trash or purge yet: set the states the way they will.
    first.state = "trashed";
    const request = () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });
    expect((await refusal(request())).code).toBe("storage_quota_reached");

    first.state = "purged";

    await expect(request()).resolves.toBeDefined();
  });

  it("raises the room available as soon as the File owner upgrades", async () => {
    let quota = PHOTO.byteLength;
    const files = world({ quotaBytes: () => quota });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const request = () =>
      files.requestUpload({
        actor: MEMBER,
        kind: "product-photo",
        size: PHOTO.byteLength,
        type: "image/jpeg",
      });
    expect((await refusal(request())).message).toContain("0 bytes of storage left");

    quota = 2 * PHOTO.byteLength;

    await expect(request()).resolves.toBeDefined();
  });

  it("checks each File owner against its own quota", async () => {
    const files = world({
      quotaBytes: (owner) => (owner.type === "user" ? null : PHOTO.byteLength),
    });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    await expect(
      files.upload(
        { ...MEMBER, activeOrganizationId: "org_2" },
        "product-photo",
        PHOTO,
        "image/jpeg",
      ),
    ).resolves.toBeDefined();
    const bigAvatar = await testImage("jpeg", { width: 64, height: 64 });
    expect(bigAvatar.byteLength).toBeGreaterThan(PHOTO.byteLength);
    await expect(files.upload(MEMBER, "avatar", bigAvatar, "image/jpeg")).resolves.toBeDefined();
  });

  it("refuses a completion whose real size exceeds its reservation, and removes the staging object", async () => {
    const files = world({ quotaBytes: () => 1000 });
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, new Uint8Array(500));

    const error = await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }));

    expect(error.code).toBe("staged_upload_mismatch");
    expect(await files.storage.list()).toEqual([]);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(0);
  });
});

describe("the File-count cap", () => {
  const SMALL_FILE_CAP = {
    "product-photo": {
      label: "Product photos",
      owner: "organization" as const,
      visibility: "public" as const,
      storage: "public",
      maxSize: MB,
      types: ["image/jpeg"],
      fileCap: 2,
    },
  };
  const request = (files: ReturnType<typeof world>, actor = MEMBER) =>
    files.requestUpload({ actor, kind: "product-photo", size: 8, type: "image/jpeg" });

  it("refuses an upload once the File owner keeps the most Files of the kind, Trashed Files included", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ kinds: SMALL_FILE_CAP, registry });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const [first, second] = registry.files;
    if (!(first && second)) {
      throw new Error("expected two Files");
    }
    // Files has no Attachments or trash yet: set the states the way they will.
    first.state = "attached";
    second.state = "trashed";

    const error = await refusal(request(files));

    expect(error.code).toBe("file_count_cap_reached");
    expect(error.message).toBe(
      "There are already 2 product photos, the most one owner may keep. Remove some before uploading more.",
    );

    second.state = "purged";
    await expect(request(files)).resolves.toBeDefined();
  });

  it("counts uploads in flight, and each owner apart", async () => {
    const files = world({ kinds: SMALL_FILE_CAP });
    await request(files);
    await request(files);

    expect((await refusal(request(files))).code).toBe("file_count_cap_reached");
    await expect(
      request(files, { ...MEMBER, activeOrganizationId: "org_2" }),
    ).resolves.toBeDefined();
  });
});

describe("a Storage allowance", () => {
  const OTHER_MEMBER = { userId: "user_other", activeOrganizationId: "org_1" };

  function allowanceWorld(allowanceBytes: Parameters<typeof world>[0] = {}) {
    return createFilesTestModule({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: OTHER_MEMBER.userId, organizationId: "org_1" },
      ],
      quotaBytes: () => 10 * PHOTO.byteLength,
      // A fake allowance source: only MEMBER has one, of two photos.
      allowanceBytes: ({ userId }) => (userId === MEMBER.userId ? 2 * PHOTO.byteLength : null),
      ...allowanceBytes,
    });
  }
  const request = (files: ReturnType<typeof allowanceWorld>, actor = MEMBER) =>
    files.requestUpload({
      actor,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });

  it("refuses only that member's uploads once they pass it, showing their usage", async () => {
    const files = allowanceWorld();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await request(files);

    const error = await refusal(request(files));

    expect(error.code).toBe("storage_allowance_reached");
    const photo = PHOTO.byteLength;
    expect(error.message).toBe(
      `You have used ${2 * photo} bytes of your storage allowance of ${2 * photo} bytes in this organization; this file is ${photo} bytes.`,
    );
    await expect(request(files, OTHER_MEMBER)).resolves.toBeDefined();
  });

  it("never stands for the File owner being over its quota", async () => {
    const files = allowanceWorld();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    expect((await refusal(request(files))).code).not.toBe("storage_quota_reached");
    for (let index = 0; index < 5; index += 1) {
      await files.upload(OTHER_MEMBER, "product-photo", PHOTO, "image/jpeg");
    }
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(
      7 * PHOTO.byteLength,
    );
  });

  it("counts the member's Trashed Files until they are purged", async () => {
    const registry = createMemoryFileRegistry();
    const files = allowanceWorld({ registry });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const [first] = registry.files;
    if (!first) {
      throw new Error("expected a File");
    }
    // Files has no trash or purge yet: set the states the way they will.
    first.state = "trashed";
    expect((await refusal(request(files))).code).toBe("storage_allowance_reached");

    first.state = "purged";

    await expect(request(files)).resolves.toBeDefined();
  });

  it("leaves personal Files alone: an allowance lives inside an organization", async () => {
    const files = allowanceWorld({ allowanceBytes: () => 0 });

    await expect(files.upload(MEMBER, "avatar", AVATAR, "image/png")).resolves.toBeDefined();
  });
});
