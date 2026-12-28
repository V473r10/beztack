/**
 * The tier of a plan in the admin routes: import takes it from the provider's
 * product metadata or from the App admin, never from the product's name, and
 * it can be corrected while the plan is out of sync with the provider.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  body: {} as Record<string, unknown>,
  existing: {} as Record<string, unknown>,
  written: [] as Record<string, unknown>[],
  getProduct: vi.fn(),
}));

/** A drizzle-style query builder: selects answer the existing plan, writes are recorded. */
function query() {
  const builder: Record<string, unknown> = {};
  for (const method of ["from", "where", "limit", "returning"]) {
    builder[method] = () => builder;
  }
  for (const method of ["set", "values"]) {
    builder[method] = (values: Record<string, unknown>) => {
      mocks.written.push(values);
      return builder;
    };
  }
  builder.then = (resolve: (rows: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve([mocks.existing]).then(resolve, reject);
  return builder;
}

vi.mock("h3", () => ({
  createError(input: { message?: string }) {
    return Object.assign(new Error(input.message ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  readBody: () => Promise.resolve(mocks.body),
}));
vi.mock("@beztack/db", () => ({
  db: { select: query, insert: query, update: query },
  plan: {},
}));
vi.mock("@/env", () => ({ env: { DEFAULT_CURRENCY: "USD" } }));
vi.mock("@/server/utils/require-auth", () => ({ requireAdmin: () => Promise.resolve() }));
vi.mock("@/server/utils/storage-overage-triggers", () => ({
  previewCatalogEdit: vi.fn(),
  recalculateAfterCatalogEdit: vi.fn(),
}));
vi.mock("@/lib/payments", () => ({
  ensurePaymentProvider: () => Promise.resolve({ provider: "polar", getProduct: mocks.getProduct }),
}));

const REMOTE = {
  id: "prod_1",
  name: "Pro - Monthly",
  type: "plan",
  price: { amount: 2900, currency: "USD" },
  interval: "month",
  intervalCount: 1,
};

type Route = { default: unknown };

async function call(route: Promise<Route>, body: Record<string, unknown>) {
  mocks.body = body;
  const handler = (await route).default as (event: unknown) => Promise<unknown>;
  return await handler({ context: { params: { id: "plan_1" } } });
}

const importPlan = (body: Record<string, unknown> = {}) =>
  call(import("../routes/api/auth/admin/plans/import.post"), {
    remoteProductId: "prod_1",
    ...body,
  });
const patchPlan = (body: Record<string, unknown>) =>
  call(import("../routes/api/auth/admin/plans/[id].patch"), body);

beforeEach(() => {
  mocks.written = [];
  mocks.getProduct.mockResolvedValue(REMOTE);
  mocks.existing = {
    id: "plan_1",
    provider: "polar",
    providerPlanId: "prod_1",
    canonicalTierId: "custom",
    displayName: "Professional",
    description: null,
    limits: null,
    price: 2900,
    currency: "USD",
    interval: "month",
    intervalCount: 1,
  };
});

describe("POST /api/auth/admin/plans/import", () => {
  it("takes the tier from the provider's product metadata", async () => {
    mocks.getProduct.mockResolvedValue({ ...REMOTE, metadata: { tier: " Basic " } });

    await importPlan();

    expect(mocks.written).toEqual([expect.objectContaining({ canonicalTierId: "basic" })]);
  });

  it("takes the tier the App admin chose", async () => {
    await importPlan({ canonicalTierId: "pro" });

    expect(mocks.written).toEqual([expect.objectContaining({ canonicalTierId: "pro" })]);
  });

  it.each([
    ["the product names no tier", undefined, {}],
    ["the product names an unknown tier", { tier: "gold" }, {}],
    ["the chosen tier is unknown", { tier: "pro" }, { canonicalTierId: "custom" }],
  ])("asks for a tier and stores nothing when %s", async (_case, metadata, body) => {
    mocks.getProduct.mockResolvedValue({ ...REMOTE, metadata });

    await expect(importPlan(body)).rejects.toMatchObject({
      statusCode: 400,
      data: { code: "plan_tier_required" },
    });
    expect(mocks.written).toEqual([]);
  });
});

describe("PATCH /api/auth/admin/plans/:id while out of sync", () => {
  it("corrects the tier, once its Storage quota change is confirmed", async () => {
    await expect(patchPlan({ canonicalTierId: "pro" })).rejects.toMatchObject({
      data: { code: "storage_quota_confirmation_required" },
    });
    await patchPlan({ canonicalTierId: "pro", confirm: true });

    expect(mocks.written).toEqual([{ canonicalTierId: "pro" }]);
  });

  it.each([
    { displayName: "Pro" },
    { canonicalTierId: "pro", displayName: "Pro" },
    { canonicalTierId: "pro", description: "New", confirm: true },
    {},
  ])("still refuses %j", async (body) => {
    await expect(patchPlan(body)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.written).toEqual([]);
  });
});
