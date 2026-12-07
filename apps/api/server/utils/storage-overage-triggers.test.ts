import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recalculateOverage: vi.fn(),
  recalculateAllOverages: vi.fn(),
}));

vi.mock("@/server/domain/files", () => ({ files: mocks }));

const { recalculateAfterCatalogEdit, recalculateAfterMembershipChange } =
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
