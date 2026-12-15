import { beforeEach, describe, expect, it, vi } from "vitest";

const GIB = 1024 ** 3;

const mocks = vi.hoisted(() => ({
  canManageBilling: vi.fn(),
  getQuery: vi.fn(),
  getStorageQuota: vi.fn(),
  requireAuth: vi.fn(),
  storageUsed: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getQuery: mocks.getQuery,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/utils/storage-quota", () => ({ getStorageQuota: mocks.getStorageQuota }));
vi.mock("@/server/domain/files", () => ({ files: { storageUsed: mocks.storageUsed } }));
vi.mock("@/server/domain/organization-access", () => ({
  organizationAccess: { canManageBilling: mocks.canManageBilling },
}));

type Handler = (event: unknown) => Promise<unknown>;

async function handler() {
  return (await import("../routes/api/files/storage.get")).default as Handler;
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

function signedIn(activeOrganizationId: string | null) {
  mocks.requireAuth.mockResolvedValue({
    user: { id: "user_1", email: "ana@example.com", role: "user" },
    session: { activeOrganizationId },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  signedIn("org_1");
  mocks.storageUsed.mockResolvedValue(0);
  mocks.getStorageQuota.mockImplementation(async ({ owner }) => ({
    owner,
    bytes: 10 * GIB,
    contributions: [{ kind: "tier", id: "basic", bytes: 10 * GIB }],
  }));
});

describe("GET /api/files/storage", () => {
  it("answers a user's own usage against their quota, with no billing check", async () => {
    mocks.getQuery.mockReturnValue({ owner: "user" });
    mocks.storageUsed.mockResolvedValue(1234);

    const response = await (await handler())({});

    expect(mocks.getStorageQuota).toHaveBeenCalledWith({
      owner: { type: "user", id: "user_1" },
      actorUserId: "user_1",
    });
    expect(mocks.storageUsed).toHaveBeenCalledWith({ type: "user", id: "user_1" });
    expect(mocks.canManageBilling).not.toHaveBeenCalled();
    expect(response).toEqual({
      owner: { type: "user", id: "user_1" },
      usedBytes: 1234,
      quotaBytes: 10 * GIB,
      contributions: [{ kind: "tier", id: "basic", bytes: 10 * GIB }],
    });
  });

  it("answers the Active organization's usage to its Billing manager", async () => {
    mocks.getQuery.mockReturnValue({ owner: "organization" });
    mocks.canManageBilling.mockResolvedValue(true);

    const response = await (await handler())({});

    expect(mocks.canManageBilling).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user_1" }),
      "org_1",
    );
    expect(response).toMatchObject({
      owner: { type: "organization", id: "org_1" },
      usedBytes: 0,
      quotaBytes: 10 * GIB,
    });
  });

  it("refuses a member who is not a Billing manager, before reading anything", async () => {
    mocks.getQuery.mockReturnValue({ owner: "organization" });
    mocks.canManageBilling.mockResolvedValue(false);

    expect(await refusal((await handler())({}))).toMatchObject({ statusCode: 403 });
    expect(mocks.getStorageQuota).not.toHaveBeenCalled();
    expect(mocks.storageUsed).not.toHaveBeenCalled();
  });

  it("answers organization_required without an Active organization", async () => {
    signedIn(null);
    mocks.getQuery.mockReturnValue({ owner: "organization" });

    expect(await refusal((await handler())({}))).toMatchObject({
      statusCode: 409,
      data: { code: "organization_required" },
    });
  });

  it("answers an unlimited quota as null", async () => {
    mocks.getQuery.mockReturnValue({ owner: "user" });
    mocks.getStorageQuota.mockResolvedValue({
      owner: { type: "user", id: "user_1" },
      bytes: null,
      contributions: [{ kind: "tier", id: "ultimate", bytes: "unlimited" }],
    });

    expect(await (await handler())({})).toMatchObject({ quotaBytes: null });
  });

  it.each([{}, { owner: "team" }])(
    "refuses an owner other than user or organization",
    async (query) => {
      mocks.getQuery.mockReturnValue(query);

      expect(await refusal((await handler())({}))).toMatchObject({ statusCode: 400 });
    },
  );
});
