import { describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule, createMemoryFileRegistry, testImage } from "./testing";

const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const PHOTO = await testImage("jpeg");
/** Link lifetime plus the completion grace: an upload is dead after this. */
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [{ userId: MEMBER.userId, organizationId: "org_1" }],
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

async function sentButNeverCompleted(files: ReturnType<typeof world>) {
  const upload = await files.requestUpload({
    actor: MEMBER,
    kind: "product-photo",
    size: PHOTO.byteLength,
    type: "image/jpeg",
  });
  await files.browser.send(upload.link, PHOTO);
  return upload;
}

describe("the staging sweep", () => {
  it("leaves nothing in storage or the registry of an upload abandoned after its link", async () => {
    const files = world();
    const upload = await sentButNeverCompleted(files);

    files.advance(UPLOAD_WINDOW_MS + 1);
    await files.sweepStaging();

    expect(await files.storage.list()).toEqual([]);
    expect(
      await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId })),
    ).toMatchObject({ code: "upload_not_found" });
  });

  it("never sweeps a Staged upload that can still complete", async () => {
    const files = world();
    const fresh = await sentButNeverCompleted(files);
    // Past its link, but a PUT that started in time may still be finishing.
    files.advance(UPLOAD_WINDOW_MS - 1);

    await files.sweepStaging();

    await expect(
      files.completeUpload({ actor: MEMBER, uploadId: fresh.uploadId }),
    ).resolves.toMatchObject({ state: "pending", size: PHOTO.byteLength });
  });
});

describe("reconciliation", () => {
  // Storage stamps objects with the real time; reconciliation compares those
  // stamps with the module's clock.
  function aligned() {
    return world({ now: new Date() });
  }

  it("deletes an object under a File owner's prefix that the registry does not know", async () => {
    const files = aligned();
    const file = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.storage.put("orgs/org_1/product-photo/stray", PHOTO);
    files.advance(2 * 60 * 60 * 1000);

    const report = await files.reconcile();

    const keys = (await files.storage.list()).map((object) => object.key);
    expect(keys).toEqual([
      expect.stringMatching(new RegExp(`^orgs/org_1/product-photo/${file.id}$`)),
    ]);
    expect(report.deletedObjects).toEqual([
      { storageLocation: "public", key: "orgs/org_1/product-photo/stray" },
    ]);
    await expect(files.resolveLink(file.id)).resolves.toMatchObject({ type: "redirect" });
  });

  it("keeps an unknown object too recent to rule out a File still being recorded", async () => {
    const files = aligned();
    await files.storage.put("orgs/org_1/product-photo/just-promoted", PHOTO);
    files.advance(5 * 60 * 1000);

    const report = await files.reconcile();

    expect(report.deletedObjects).toEqual([]);
    expect((await files.storage.list()).map((object) => object.key)).toEqual([
      "orgs/org_1/product-photo/just-promoted",
    ]);
  });

  it("leaves staging alone: Staged uploads belong to the sweep", async () => {
    const files = aligned();
    await sentButNeverCompleted(files);
    files.advance(2 * 60 * 60 * 1000);

    expect((await files.reconcile()).deletedObjects).toEqual([]);
    expect(await files.storage.list()).toHaveLength(1);
  });

  it("reports a File whose bytes are missing, and changes nothing about it", async () => {
    const files = aligned();
    const file = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const [stored] = await files.storage.list();
    await files.storage.remove(stored?.key ?? "");
    files.advance(2 * 60 * 60 * 1000);

    const report = await files.reconcile();

    expect(report.missingFiles).toEqual([
      { storageLocation: "public", key: stored?.key, fileId: file.id },
    ]);
    expect(report.deletedObjects).toEqual([]);
    expect(await files.storageUsed({ type: "organization", id: "org_1" })).toBe(PHOTO.byteLength);
    expect((await files.reconcile()).missingFiles).toEqual(report.missingFiles);
    expect(files.notices[0]?.text).toContain(file.id);
  });
});

describe("the storage alarm", () => {
  it("notifies the operator once when the total bytes stored pass the threshold", async () => {
    const files = world({ storageAlarmBytes: PHOTO.byteLength + 1 });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.checkStorageAlarm();
    expect(files.notices).toEqual([]);

    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.checkStorageAlarm();
    await files.checkStorageAlarm();

    expect(files.notices).toHaveLength(1);
    expect(files.notices[0]?.text).toContain(`${2 * PHOTO.byteLength} bytes`);
  });

  it("notifies again on the next crossing, after usage fell back under the threshold", async () => {
    const registry = createMemoryFileRegistry();
    const files = world({ registry, storageAlarmBytes: PHOTO.byteLength + 1 });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.checkStorageAlarm();
    // Files has no purge yet: purge one the way it will.
    const purged = registry.files[0];
    if (!purged) {
      throw new Error("expected a File");
    }
    purged.state = "purged";
    await files.checkStorageAlarm();

    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.checkStorageAlarm();

    expect(files.notices).toHaveLength(2);
  });

  it("stays silent without a configured threshold", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    await files.checkStorageAlarm();

    expect(files.notices).toEqual([]);
  });
});
