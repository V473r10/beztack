/**
 * The Storage overage timeline (ADR 0010), on an injected clock: start,
 * grace period, read-only, and day 180.
 */
import { describe, expect, it } from "vitest";
import { FilesError, type FileOwner } from "./contract";
import { createFilesTestModule, testImage } from "./testing";

const DAY_MS = 24 * 60 * 60 * 1000;
const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const ADMIN = { userId: "user_admin", activeOrganizationId: "org_1" };
const ORG: FileOwner = { type: "organization", id: "org_1" };
const PRODUCT = { type: "test-product", id: "product_1" };
const PHOTO = await testImage("jpeg");
const INVOICE = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

/** A world whose org_1 quota the test lowers and raises, like a Downgrade and an upgrade. */
function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  const quota: { bytes: number | null } = { bytes: null };
  const files = createFilesTestModule({
    memberships: [
      { userId: MEMBER.userId, organizationId: "org_1" },
      { userId: ADMIN.userId, organizationId: "org_1", role: "admin" },
    ],
    records: { product_1: { organizationId: "org_1" } },
    quotaBytes: (owner) => (owner.id === "org_1" ? quota.bytes : null),
    ...options,
  });
  return Object.assign(files, {
    setQuota(bytes: number | null) {
      quota.bytes = bytes;
    },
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

describe("starting a Storage overage", () => {
  it("a quota drop below usage starts one, with a 30-day grace period, and uploads stop", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(PHOTO.byteLength * 3);
    expect(await files.recalculateOverage({ owner: ORG })).toBeNull();

    files.setQuota(PHOTO.byteLength);
    const overage = await files.recalculateOverage({ owner: ORG });

    expect(overage).toEqual({
      owner: ORG,
      startedAt: files.now(),
      readOnlyAt: new Date(files.now().getTime() + 30 * DAY_MS),
      trashAt: new Date(files.now().getTime() + 180 * DAY_MS),
      consumesAllowance: true,
      phase: "grace",
    });
    expect(await files.storageOverage(ORG)).toEqual(overage);
    const error = await refusal(
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 1, type: "image/jpeg" }),
    );
    expect(error.code).toBe("storage_overage");
    expect(error.statusCode).toBe(409);
  });
});

describe("uploads during an overage", () => {
  it("an upload in flight when the overage starts cannot complete", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    const upload = await files.requestUpload({
      actor: MEMBER,
      kind: "product-photo",
      size: PHOTO.byteLength,
      type: "image/jpeg",
    });
    await files.browser.send(upload.link, PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });

    const error = await refusal(files.completeUpload({ actor: MEMBER, uploadId: upload.uploadId }));

    expect(error.code).toBe("storage_overage");
    expect(await files.storageUsed(ORG)).toBe(PHOTO.byteLength);
  });
});

describe("recalculating a File owner that stores nothing", () => {
  it("answers no overage without reading its quota", async () => {
    let quotaReads = 0;
    const files = createFilesTestModule({
      quotaBytes: () => {
        quotaReads += 1;
        return 0;
      },
    });

    expect(await files.recalculateOverage({ owner: ORG })).toBeNull();
    expect(quotaReads).toBe(0);
  });
});

describe("ending a Storage overage", () => {
  it("ends at once when the quota rises, and uploads resume", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });

    files.setQuota(PHOTO.byteLength * 10);
    // An upgrade is read on the next upload request, before any recalculation.
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");

    expect(await files.storageOverage(ORG)).toBeNull();
  });

  it("ends at once when the owner purges enough of its trash", async () => {
    const files = world();
    const first = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(PHOTO.byteLength);
    await files.recalculateOverage({ owner: ORG });

    // Trashed Files still count: trashing alone does not end it.
    await files.trash({ actor: MEMBER, fileId: first.id });
    expect(await files.storageOverage(ORG)).not.toBeNull();
    await files.purge({ actor: ADMIN, fileId: first.id, confirm: true });

    expect(await files.storageOverage(ORG)).toBeNull();
  });
});

describe("after the grace period", () => {
  async function readOnlyWorld() {
    const files = world();
    const attached = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: attached.id, record: PRODUCT, slot: "photo" });
    const pending = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(PHOTO.byteLength);
    await files.recalculateOverage({ owner: ORG });
    return { files, attached, pending };
  }

  it("Files can still be changed during the grace period", async () => {
    const { files, attached, pending } = await readOnlyWorld();
    files.advance(29 * DAY_MS);

    expect((await files.resolveLink(attached.id)).type).toBe("redirect");
    await files.attach({ actor: MEMBER, fileId: pending.id, record: PRODUCT, slot: "gallery" });
  });

  it("writes are refused and Public Files answer a placeholder", async () => {
    const { files, attached, pending } = await readOnlyWorld();
    files.advance(30 * DAY_MS);

    expect((await files.storageOverage(ORG))?.phase).toBe("read_only");
    expect(await files.resolveLink(attached.id)).toEqual({ type: "placeholder" });
    for (const write of [
      files.attach({ actor: MEMBER, fileId: pending.id, record: PRODUCT, slot: "gallery" }),
      files.requestUpload({ actor: MEMBER, kind: "product-photo", size: 1, type: "image/jpeg" }),
    ]) {
      expect((await refusal(write)).code).toMatch(/^storage_(read_only|overage)$/);
    }
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toHaveLength(1);
  });

  it("a Private File stays readable by whoever its records allow", async () => {
    const files = world();
    const invoice = await files.upload(MEMBER, "invoice", INVOICE, "application/pdf");
    await files.attach({ actor: MEMBER, fileId: invoice.id, record: PRODUCT, slot: "invoice" });
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });
    files.advance(30 * DAY_MS);

    const link = await files.resolveLink(invoice.id, { viewer: async () => MEMBER });

    expect(link.type).toBe("signed");
  });

  it("reads, trash and purge still work, and purging enough lifts the restriction", async () => {
    const { files, attached, pending } = await readOnlyWorld();
    files.advance(30 * DAY_MS);

    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toHaveLength(1);
    await files.trash({ actor: MEMBER, fileId: pending.id });
    // Restoring is a change: refused while read-only.
    expect((await refusal(files.restore({ actor: ADMIN, fileId: pending.id }))).code).toBe(
      "storage_read_only",
    );
    await files.purge({ actor: ADMIN, fileId: pending.id, confirm: true });

    expect(await files.storageOverage(ORG)).toBeNull();
    expect((await files.resolveLink(attached.id)).type).toBe("redirect");
    await files.detach({ actor: MEMBER, fileId: attached.id, record: PRODUCT, slot: "photo" });
  });

  it("detaching a File's last Attachment still trashes it, like trashing it does", async () => {
    const { files, attached } = await readOnlyWorld();
    files.advance(30 * DAY_MS);

    const detached = await files.detach({
      actor: MEMBER,
      fileId: attached.id,
      record: PRODUCT,
      slot: "photo",
    });

    expect(detached.state).toBe("trashed");
    expect(await files.attachments({ actor: MEMBER, record: PRODUCT })).toEqual([]);
  });
});

describe("the grace period allowance", () => {
  it("a second overage within 12 months gets only what remains of the 30 days", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });
    files.advance(10 * DAY_MS);
    files.setQuota(null);
    await files.recalculateOverage({ owner: ORG });

    files.advance(100 * DAY_MS);
    files.setQuota(1);
    const second = await files.recalculateOverage({ owner: ORG });

    expect(second?.readOnlyAt).toEqual(new Date(files.now().getTime() + 20 * DAY_MS));
  });

  it("an owner who used it all up goes straight to read-only", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });
    files.advance(40 * DAY_MS);
    files.setQuota(null);
    await files.recalculateOverage({ owner: ORG });

    files.advance(DAY_MS);
    files.setQuota(1);
    const second = await files.recalculateOverage({ owner: ORG });

    expect(second?.phase).toBe("read_only");
    expect(second?.readOnlyAt).toEqual(files.now());
  });

  it("is whole again 12 months after the grace it used", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });
    files.advance(40 * DAY_MS);
    files.setQuota(null);
    await files.recalculateOverage({ owner: ORG });

    files.advance(365 * DAY_MS);
    files.setQuota(1);
    const later = await files.recalculateOverage({ owner: ORG });

    expect(later?.readOnlyAt).toEqual(new Date(files.now().getTime() + 30 * DAY_MS));
  });

  it("an overage caused by a catalog edit gets its grace without using the allowance", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    const fromCatalog = await files.recalculateOverage({ owner: ORG, cause: "catalog_edit" });
    expect(fromCatalog?.consumesAllowance).toBe(false);
    files.advance(40 * DAY_MS);
    files.setQuota(null);
    await files.recalculateOverage({ owner: ORG });

    files.advance(DAY_MS);
    files.setQuota(1);
    const next = await files.recalculateOverage({ owner: ORG });

    expect(next?.readOnlyAt).toEqual(new Date(files.now().getTime() + 30 * DAY_MS));
  });

  it("a tier's own grace period, from the Pricing catalog, is used when shorter", async () => {
    const files = world({ graceDays: () => 7 });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);

    const overage = await files.recalculateOverage({ owner: ORG });

    expect(overage?.readOnlyAt).toEqual(new Date(files.now().getTime() + 7 * DAY_MS));
  });
});

describe("overage notices", () => {
  /** Run the daily step once a day for `days` days. */
  async function runDaily(files: ReturnType<typeof world>, days: number) {
    for (let day = 0; day < days; day += 1) {
      files.advance(DAY_MS);
      await files.stepOverages();
    }
  }

  it("go out at the start, before the grace period ends, and 30, 7 and 1 days before trashing, once each", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    const overage = await files.recalculateOverage({ owner: ORG });
    expect(files.overageNotices).toEqual([
      { kind: "started", overage, usedBytes: PHOTO.byteLength, quotaBytes: 1 },
    ]);
    const sentOn: Array<[string, number]> = [];
    let seen = files.overageNotices.length;

    for (let day = 1; day < 180; day += 1) {
      files.advance(DAY_MS);
      await files.stepOverages();
      for (const notice of files.overageNotices.slice(seen)) {
        sentOn.push([notice.kind, day]);
      }
      seen = files.overageNotices.length;
    }

    expect(sentOn).toEqual([
      ["grace_ending", 27],
      ["trash_in_30_days", 150],
      ["trash_in_7_days", 173],
      ["trash_in_1_day", 179],
    ]);
  });

  it("a step that missed days sends only the most urgent one", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });

    files.advance(175 * DAY_MS);
    await files.stepOverages();
    await runDaily(files, 4);

    expect(files.overageNotices.map((notice) => notice.kind)).toEqual([
      "started",
      "trash_in_7_days",
      "trash_in_1_day",
    ]);
  });

  it("a notice that fails to send is sent again by the next step", async () => {
    let failing = true;
    const sent: string[] = [];
    const quota: { bytes: number | null } = { bytes: null };
    const flaky = createFilesTestModule({
      memberships: [{ userId: MEMBER.userId, organizationId: "org_1" }],
      quotaBytes: () => quota.bytes,
      notifyOwner: async (notice) => {
        if (failing) {
          throw new Error("email is down");
        }
        sent.push(notice.kind);
      },
    });
    await flaky.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    quota.bytes = 1;

    await expect(flaky.recalculateOverage({ owner: ORG })).rejects.toThrow("email is down");
    expect(await flaky.storageOverage(ORG)).not.toBeNull();
    failing = false;
    await flaky.stepOverages();
    await flaky.stepOverages();

    expect(sent).toEqual(["started"]);
  });
});

describe("day 180", () => {
  /** Three photos, oldest first, the oldest attached; then a quota for one. */
  async function overWorld() {
    const files = world();
    const oldest = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: oldest.id, record: PRODUCT, slot: "photo" });
    files.advance(1000);
    const middle = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.attach({ actor: MEMBER, fileId: middle.id, record: PRODUCT, slot: "gallery" });
    files.advance(1000);
    const newest = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(PHOTO.byteLength * 2 - 1);
    await files.recalculateOverage({ owner: ORG });
    for (let day = 1; day <= 180; day += 1) {
      files.advance(DAY_MS);
      await files.stepOverages();
    }
    return { files, oldest, middle, newest };
  }

  it("trashes only the newest Files needed to get under the quota, which ends the overage", async () => {
    const { files, oldest, middle, newest } = await overWorld();

    expect(files.overageNotices.at(-1)?.kind).toBe("trash_in_1_day");
    expect((await files.resolveLink(oldest.id)).type).toBe("redirect");
    await expect(files.resolveLink(middle.id)).rejects.toMatchObject({ code: "file_not_found" });
    await expect(files.resolveLink(newest.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect(await files.storageOverage(ORG)).toBeNull();
    expect(await files.storageUsed(ORG)).toBe(PHOTO.byteLength);
  });

  it("Files Beztack trashed keep their Attachments, and restoring one needs room under the quota", async () => {
    const { files, middle, newest } = await overWorld();
    const slots = async () =>
      (await files.attachments({ actor: MEMBER, record: PRODUCT })).map((a) => a.slot).sort();
    expect(await slots()).toEqual(["gallery", "photo"]);

    const error = await refusal(files.restore({ actor: ADMIN, fileId: middle.id }));
    expect(error.code).toBe("storage_quota_reached");

    files.setQuota(PHOTO.byteLength * 2);
    const restored = await files.restore({ actor: ADMIN, fileId: middle.id });
    expect(restored.state).toBe("attached");
    expect((await files.resolveLink(middle.id)).type).toBe("redirect");
    expect((await refusal(files.restore({ actor: ADMIN, fileId: newest.id }))).code).toBe(
      "storage_quota_reached",
    );
    expect((await files.restore({ actor: MEMBER, fileId: newest.id }).catch((e) => e)).code).toBe(
      "restore_not_allowed",
    );
  });

  it("an owner back under the quota before day 180 loses nothing", async () => {
    const files = world();
    const photo = await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    files.setQuota(1);
    await files.recalculateOverage({ owner: ORG });
    files.advance(170 * DAY_MS);
    files.setQuota(null);

    files.advance(20 * DAY_MS);
    const step = await files.stepOverages();

    expect(step).toEqual({ started: 0, ended: 1, notices: 0, trashedFiles: 0 });
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
  });
});

describe("the daily step", () => {
  it("starts the overage of a File owner whose Membership lapsed with no billing event", async () => {
    const files = world();
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    // The paid period ends: the quota drops, and no webhook says so.
    files.setQuota(1);

    files.advance(DAY_MS);
    const step = await files.stepOverages();

    expect(step).toEqual({ started: 1, ended: 0, notices: 1, trashedFiles: 0 });
    expect((await files.storageOverage(ORG))?.startedAt).toEqual(files.now());
    expect(files.overageNotices.map((notice) => notice.kind)).toEqual(["started"]);
  });
});

describe("a Pricing catalog edit", () => {
  it("recalculates every File owner storing Files, without using their allowance", async () => {
    const quotas = new Map<string, number | null>();
    const files = createFilesTestModule({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: MEMBER.userId, organizationId: "org_2" },
      ],
      quotaBytes: (owner) => quotas.get(owner.id) ?? null,
    });
    await files.upload(MEMBER, "product-photo", PHOTO, "image/jpeg");
    await files.upload(
      { ...MEMBER, activeOrganizationId: "org_2" },
      "product-photo",
      PHOTO,
      "image/jpeg",
    );
    await files.upload(MEMBER, "avatar", PHOTO, "image/jpeg");
    quotas.set("org_1", 1);
    quotas.set(MEMBER.userId, 1);

    const result = await files.recalculateAllOverages({ cause: "catalog_edit" });

    expect(result).toEqual({ started: 2, ended: 0 });
    expect((await files.storageOverage(ORG))?.consumesAllowance).toBe(false);
    expect(await files.storageOverage({ type: "organization", id: "org_2" })).toBeNull();

    quotas.clear();
    expect(await files.recalculateAllOverages({ cause: "catalog_edit" })).toEqual({
      started: 0,
      ended: 2,
    });
  });
});
