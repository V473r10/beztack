import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recalculateOverage: vi.fn(),
  recalculateAllOverages: vi.fn(),
  previewQuotaChange: vi.fn(),
}));

vi.mock("@/server/domain/files", () => ({ files: mocks }));

const { previewCatalogEdit, recalculateAfterCatalogEdit, recalculateAfterMembershipChange } =
  await import("./storage-overage-triggers");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("after a Membership changes", () => {
  it("recalculates the organization and the user it touched", async () => {
    await recalculateAfterMembershipChange({ userId: "user_1", organizationId: "org_1" });

    expect(mocks.recalculateOverage.mock.calls).toEqual([
      [{ owner: { type: "organization", id: "org_1" }, cause: "entitlements" }],
      [{ owner: { type: "user", id: "user_1" }, cause: "entitlements" }],
    ]);
  });

  it("never fails the billing change it follows", async () => {
    mocks.recalculateOverage.mockRejectedValue(new Error("database down"));

    await expect(recalculateAfterMembershipChange({ userId: "user_1" })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("after a Pricing catalog edit", () => {
  it("recalculates every File owner as a catalog edit", async () => {
    mocks.recalculateAllOverages.mockResolvedValue({ started: 1, ended: 0 });

    await recalculateAfterCatalogEdit();

    expect(mocks.recalculateAllOverages).toHaveBeenCalledWith({ cause: "catalog_edit" });
  });
});

describe("before a Pricing catalog edit is saved", () => {
  const change = { kind: "tier", id: "pro", source: "plan_pro", bytes: 0 };

  it("previews the change through Files", async () => {
    mocks.previewQuotaChange.mockResolvedValue({ owners: [], excessBytes: 0 });

    expect(await previewCatalogEdit([change])).toEqual({ owners: [], excessBytes: 0 });
    expect(mocks.previewQuotaChange).toHaveBeenCalledWith({ change });
  });

  it("previews several changes as one: the owners of each, and their excess in total", async () => {
    const owner = (id: string, excessBytes: number) => ({
      owner: { type: "organization", id },
      usedBytes: 10 + excessBytes,
      quotaBytes: 10,
      excessBytes,
    });
    mocks.previewQuotaChange
      .mockResolvedValueOnce({ owners: [owner("org_1", 5)], excessBytes: 5 })
      .mockResolvedValueOnce({ owners: [owner("org_2", 7)], excessBytes: 7 });
    const moved = { kind: "tier", id: "basic", bytes: 10 };

    expect(await previewCatalogEdit([change, moved])).toEqual({
      owners: [owner("org_1", 5), owner("org_2", 7)],
      excessBytes: 12,
    });
    expect(mocks.previewQuotaChange.mock.calls).toEqual([[{ change }], [{ change: moved }]]);
  });

  it("fails when the preview does, so the edit is not saved unseen", async () => {
    mocks.previewQuotaChange.mockRejectedValue(new Error("database down"));

    await expect(previewCatalogEdit([change])).rejects.toThrow("database down");
  });
});
