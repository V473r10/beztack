/**
 * PATCH /api/auth/admin/plans/:id and a tier's storage contribution (ADR 0010):
 * lowering it first answers a preview of the File owners it would put over
 * their Storage quota, and saves only once confirmed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const GIB = 1024 ** 3;

const mocks = vi.hoisted(() => ({
  body: {} as Record<string, unknown>,
  existing: {} as Record<string, unknown>,
  updates: [] as unknown[],
  previewCatalogEdit: vi.fn(),
  recalculateAfterCatalogEdit: vi.fn(),
}));

/** A drizzle-style query builder: selects answer the existing plan, updates are recorded. */
function query(kind: "select" | "update") {
  const builder: Record<string, unknown> = {};
  for (const method of ["from", "where", "limit", "returning"]) {
    builder[method] = () => builder;
  }
  builder.set = (values: unknown) => {
    mocks.updates.push(values);
    return builder;
  };
  builder.then = (resolve: (rows: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(kind === "select" ? [mocks.existing] : [{ ...mocks.existing }]).then(
      resolve,
      reject,
    );
  return builder;
}

vi.mock("@/server/utils/storage-overage-triggers", () => ({
  previewCatalogEdit: mocks.previewCatalogEdit,
  recalculateAfterCatalogEdit: mocks.recalculateAfterCatalogEdit,
}));
vi.mock("h3", () => ({
  createError(input: { message?: string; statusCode?: number; data?: unknown }) {
    return Object.assign(new Error(input.message ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  readBody: () => Promise.resolve(mocks.body),
}));
vi.mock("@beztack/db", () => ({
  db: { select: () => query("select"), update: () => query("update") },
  plan: {},
}));
vi.mock("@/server/utils/require-auth", () => ({ requireAdmin: () => Promise.resolve() }));
vi.mock("@/lib/payments", () => ({ ensurePaymentProvider: vi.fn() }));

const PREVIEW = {
  owners: [
    {
      owner: { type: "organization", id: "org_1" },
      usedBytes: 30 * GIB,
      quotaBytes: 10 * GIB,
      excessBytes: 20 * GIB,
    },
  ],
  excessBytes: 20 * GIB,
};

async function patch(body: Record<string, unknown>) {
  mocks.body = body;
  const handler = (await import("../routes/api/auth/admin/plans/[id].patch")).default as (
    event: unknown,
  ) => Promise<unknown>;
  return await handler({ context: { params: { id: "plan_pro" } } });
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { statusCode?: number; data?: unknown };
  }
  throw new Error("expected a refusal");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updates = [];
  mocks.existing = {
    id: "plan_pro",
    providerPlanId: null,
    canonicalTierId: "pro",
    limits: { users: 50, storageBytes: 100 * GIB },
  };
  mocks.previewCatalogEdit.mockResolvedValue(PREVIEW);
});

describe("lowering a tier's storage contribution", () => {
  it("without confirmation answers the preview and changes nothing", async () => {
    const error = await refusal(patch({ limits: { users: 50, storageBytes: 10 * GIB } }));

    expect(error.statusCode).toBe(409);
    expect(error.data).toEqual({ code: "storage_quota_confirmation_required", preview: PREVIEW });
    expect(mocks.previewCatalogEdit).toHaveBeenCalledWith([
      { kind: "tier", id: "pro", source: "plan_pro", bytes: 10 * GIB },
    ]);
    expect(mocks.updates).toEqual([]);
    expect(mocks.recalculateAfterCatalogEdit).not.toHaveBeenCalled();
  });

  it.each([
    ["removing it", { users: 50 }, 0],
    ["making an unlimited one limited", { storageBytes: 5 * GIB }, 5 * GIB],
  ])("needs confirmation too when %s", async (_case, limits, bytes) => {
    if (bytes > 0) {
      mocks.existing.limits = { storageBytes: -1 };
    }

    const error = await refusal(patch({ limits }));

    expect(error.statusCode).toBe(409);
    expect(mocks.previewCatalogEdit).toHaveBeenCalledWith([expect.objectContaining({ bytes })]);
    expect(mocks.updates).toEqual([]);
  });

  it("once confirmed, saves the limit and recalculates every File owner", async () => {
    await patch({ limits: { users: 50, storageBytes: 10 * GIB }, confirm: true });

    expect(mocks.updates).toEqual([{ limits: { users: 50, storageBytes: 10 * GIB } }]);
    expect(mocks.recalculateAfterCatalogEdit).toHaveBeenCalledOnce();
  });
});

describe("changing limits without lowering storage", () => {
  it.each([
    ["raising it", { storageBytes: 200 * GIB }],
    ["making it unlimited", { storageBytes: -1 }],
    ["keeping it", { users: 10, storageBytes: 100 * GIB }],
  ])("%s needs no confirmation, and still recalculates", async (_case, limits) => {
    await patch({ limits });

    expect(mocks.previewCatalogEdit).not.toHaveBeenCalled();
    expect(mocks.updates).toEqual([{ limits }]);
    expect(mocks.recalculateAfterCatalogEdit).toHaveBeenCalledOnce();
  });
});

describe("moving a plan to another tier", () => {
  it("without confirmation answers the preview of both tiers and changes nothing", async () => {
    const error = await refusal(patch({ canonicalTierId: "basic" }));

    expect(error.statusCode).toBe(409);
    expect(error.data).toEqual({ code: "storage_quota_confirmation_required", preview: PREVIEW });
    // Its old tier loses what the row contributed; its new tier may get it instead.
    expect(mocks.previewCatalogEdit).toHaveBeenCalledWith([
      { kind: "tier", id: "pro", source: "plan_pro", bytes: 0 },
      { kind: "tier", id: "basic", bytes: 100 * GIB },
    ]);
    expect(mocks.updates).toEqual([]);
    expect(mocks.recalculateAfterCatalogEdit).not.toHaveBeenCalled();
  });

  it("previews the new tier with the limits sent along", async () => {
    await refusal(patch({ canonicalTierId: "basic", limits: { storageBytes: 5 * GIB } }));

    expect(mocks.previewCatalogEdit).toHaveBeenCalledWith([
      { kind: "tier", id: "pro", source: "plan_pro", bytes: 0 },
      { kind: "tier", id: "basic", bytes: 5 * GIB },
    ]);
  });

  it("once confirmed, saves it and recalculates every File owner", async () => {
    await patch({ canonicalTierId: "basic", confirm: true });

    expect(mocks.updates).toEqual([{ canonicalTierId: "basic" }]);
    expect(mocks.recalculateAfterCatalogEdit).toHaveBeenCalledOnce();
  });

  it("needs no confirmation when it can only raise storage", async () => {
    mocks.existing.limits = { users: 50 };

    await patch({ canonicalTierId: "basic", limits: { storageBytes: -1 } });

    expect(mocks.previewCatalogEdit).not.toHaveBeenCalled();
    expect(mocks.recalculateAfterCatalogEdit).toHaveBeenCalledOnce();
  });

  it("keeping the same tier is no move", async () => {
    await patch({ canonicalTierId: "pro", displayName: "Pro" });

    expect(mocks.previewCatalogEdit).not.toHaveBeenCalled();
    expect(mocks.recalculateAfterCatalogEdit).not.toHaveBeenCalled();
  });
});
