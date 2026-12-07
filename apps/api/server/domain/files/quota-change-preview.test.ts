/**
 * Previewing a change in what entitlements contribute to Storage quotas
 * (ADR 0010): a lower storage contribution on a tier's Pricing catalog row, later a
 * seat removed. The preview changes nothing; confirming the change and
 * recalculating starts overages for exactly the owners it named.
 */
import { describe, expect, it } from "vitest";
import type { ContributionChange, FileOwner } from "./contract";
import { createFilesTestModule, testImage } from "./testing";

const DAY_MS = 24 * 60 * 60 * 1000;
const PHOTO = await testImage("jpeg");
const SIZE = PHOTO.byteLength;
const MEMBER = "user_member";

function organization(id: string): FileOwner {
  return { type: "organization", id };
}

/**
 * A Pricing catalog with one row per tier, keyed by the row's id, and File
 * owners on those tiers. A seat adds `seatBytes` to its organization.
 */
function world(tiers: Record<string, string>, catalog: Record<string, number | null>) {
  const seats = new Map<string, { id: string; bytes: number }>();
  const contributions = (owner: FileOwner) => {
    const tier = tiers[owner.id];
    const list: Array<{ kind: string; id: string; source?: string; bytes: number | null }> = [];
    if (tier) {
      list.push({ kind: "tier", id: tier, source: `plan_${tier}`, bytes: catalog[tier] ?? 0 });
    }
    const seat = seats.get(owner.id);
    if (seat) {
      list.push({ kind: "seat", id: seat.id, bytes: seat.bytes });
    }
    return list;
  };
  const sum = (list: Array<{ bytes: number | null }>) =>
    list.some((one) => one.bytes === null)
      ? null
      : list.reduce((total, one) => total + (one.bytes ?? 0), 0);

  const files = createFilesTestModule({
    memberships: Object.keys(tiers).map((organizationId) => ({
      userId: MEMBER,
      organizationId,
    })),
    quotaBytes: (owner) => (tiers[owner.id] ? sum(contributions(owner)) : null),
    quotaChange(owner, change) {
      const list = contributions(owner);
      const applies =
        change.owners?.some((one) => one.type === owner.type && one.id === owner.id) ?? true;
      const after = list.map((one) =>
        applies &&
        one.kind === change.kind &&
        one.id === change.id &&
        (change.source === undefined || one.source === change.source)
          ? { ...one, bytes: change.bytes === "unlimited" ? null : change.bytes }
          : one,
      );
      return { before: sum(list), after: sum(after) };
    },
  });
  return Object.assign(files, {
    /** Upload `count` photos into an organization. */
    async fill(organizationId: string, count: number) {
      for (let index = 0; index < count; index += 1) {
        await files.upload(
          { userId: MEMBER, activeOrganizationId: organizationId },
          "product-photo",
          PHOTO,
          "image/jpeg",
        );
      }
    },
    setLimit(tier: string, bytes: number | null) {
      catalog[tier] = bytes;
    },
    addSeat(organizationId: string, seat: { id: string; bytes: number }) {
      seats.set(organizationId, seat);
    },
  });
}

describe("previewing a lower storage contribution on a tier", () => {
  it("names the File owners it would put over their quota and their total excess, and changes nothing", async () => {
    const files = world({ org_1: "pro", org_2: "pro", org_3: "pro" }, { pro: 10 * SIZE });
    await files.fill("org_1", 3);
    await files.fill("org_2", 2);
    await files.fill("org_3", 1);

    const preview = await files.previewQuotaChange({
      change: { kind: "tier", id: "pro", source: "plan_pro", bytes: SIZE },
    });

    expect(preview.excessBytes).toBe(3 * SIZE);
    expect(preview.owners).toEqual(
      expect.arrayContaining([
        {
          owner: organization("org_1"),
          usedBytes: 3 * SIZE,
          quotaBytes: SIZE,
          excessBytes: 2 * SIZE,
        },
        { owner: organization("org_2"), usedBytes: 2 * SIZE, quotaBytes: SIZE, excessBytes: SIZE },
      ]),
    );
    expect(preview.owners).toHaveLength(2);
    expect(await files.storageOverage(organization("org_1"))).toBeNull();
    await files.fill("org_1", 1);
  });

  it("leaves out owners on other tiers or other rows of the tier, and owners storing nothing", async () => {
    const files = world({ org_1: "basic", org_2: "pro" }, { basic: 10 * SIZE, pro: 10 * SIZE });
    await files.fill("org_1", 3);

    for (const change of [
      { kind: "tier", id: "pro", source: "plan_pro", bytes: 0 },
      { kind: "tier", id: "basic", source: "plan_basic_yearly", bytes: 0 },
    ]) {
      expect(await files.previewQuotaChange({ change })).toEqual({ owners: [], excessBytes: 0 });
    }
  });

  it("leaves out an owner already over whose excess the change does not grow", async () => {
    const files = world({ org_1: "pro" }, { pro: 10 * SIZE });
    await files.fill("org_1", 3);
    files.addSeat("org_1", { id: "seat_1", bytes: 0 });
    files.setLimit("pro", SIZE);
    await files.recalculateAllOverages({ cause: "catalog_edit" });

    const preview = await files.previewQuotaChange({
      change: { kind: "seat", id: "seat_1", bytes: 0 },
    });

    expect(preview).toEqual({ owners: [], excessBytes: 0 });
  });

  it("names nobody when the limit goes up", async () => {
    const files = world({ org_1: "pro" }, { pro: 2 * SIZE });
    await files.fill("org_1", 2);

    const preview = await files.previewQuotaChange({
      change: { kind: "tier", id: "pro", source: "plan_pro", bytes: "unlimited" },
    });

    expect(preview).toEqual({ owners: [], excessBytes: 0 });
  });
});

describe("previewing a seat removed", () => {
  it("tells how far over its quota the organization would be", async () => {
    const files = world({ org_1: "pro", org_2: "pro" }, { pro: 2 * SIZE });
    files.addSeat("org_1", { id: "seat_1", bytes: 2 * SIZE });
    files.addSeat("org_2", { id: "seat_1", bytes: 2 * SIZE });
    await files.fill("org_1", 3);
    await files.fill("org_2", 3);
    const removal: ContributionChange = {
      kind: "seat",
      id: "seat_1",
      bytes: 0,
      owners: [organization("org_1")],
    };

    const preview = await files.previewQuotaChange({ change: removal });

    expect(preview).toEqual({
      owners: [
        {
          owner: organization("org_1"),
          usedBytes: 3 * SIZE,
          quotaBytes: 2 * SIZE,
          excessBytes: SIZE,
        },
      ],
      excessBytes: SIZE,
    });
  });
});

describe("confirming a lower storage contribution", () => {
  it("starts overages for exactly the owners the preview named, without using their allowance", async () => {
    const files = world(
      { org_1: "pro", org_2: "pro", org_3: "basic" },
      { pro: 10 * SIZE, basic: 0 },
    );
    await files.fill("org_1", 3);
    await files.fill("org_2", 1);
    const preview = await files.previewQuotaChange({
      change: { kind: "tier", id: "pro", source: "plan_pro", bytes: 2 * SIZE },
    });

    files.setLimit("pro", 2 * SIZE);
    const result = await files.recalculateAllOverages({ cause: "catalog_edit" });

    expect(preview.owners.map(({ owner }) => owner)).toEqual([organization("org_1")]);
    expect(result).toEqual({ started: 1, ended: 0 });
    const overage = await files.storageOverage(organization("org_1"));
    expect(overage).toMatchObject({
      consumesAllowance: false,
      readOnlyAt: new Date(files.now().getTime() + 30 * DAY_MS),
    });
    expect(await files.storageOverage(organization("org_2"))).toBeNull();
  });

  it("raising the limit again ends the overages it resolves", async () => {
    const files = world({ org_1: "pro" }, { pro: 10 * SIZE });
    await files.fill("org_1", 3);
    files.setLimit("pro", SIZE);
    await files.recalculateAllOverages({ cause: "catalog_edit" });

    files.setLimit("pro", 3 * SIZE);
    const result = await files.recalculateAllOverages({ cause: "catalog_edit" });

    expect(result).toEqual({ started: 0, ended: 1 });
    expect(await files.storageOverage(organization("org_1"))).toBeNull();
  });
});
