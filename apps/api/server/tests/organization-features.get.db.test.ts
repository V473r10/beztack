/**
 * GET /api/organization/features, with the real Membership and Pricing catalog
 * queries over Postgres. Faked: auth, env, the Payment provider and the HTTP
 * framework. Each Membership comes from an Admin tier override.
 *
 * Runs when TEST_DATABASE_URL names a throwaway database whose name ends in
 * `_test` (the schema is dropped and rebuilt from the real migrations);
 * skipped otherwise, except on CI, where it must run.
 */
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the organization features tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../packages/db/drizzle");

vi.mock("h3", () => ({
  createError(input: { message?: string; statusMessage?: string }) {
    return Object.assign(new Error(input.message ?? input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getQuery: () => ({ organizationId: "org_1" }),
}));
vi.mock("@/env", () => ({
  env: { PAYMENT_PROVIDER: "polar", SUBSCRIPTION_MODE: "organization" },
}));
vi.mock("@/lib/payments", () => ({ ensurePaymentProvider: vi.fn() }));
vi.mock("@/server/utils/auth", () => ({
  auth: {
    api: { getSession: async () => ({ user: { id: "user_1" }, session: {} }) },
  },
}));
vi.mock("@/server/utils/organization-access", () => ({ assertOrganizationMember: vi.fn() }));

type Response = {
  data: {
    membership: { tier: string };
    features: { available: string[]; limits: Record<string, number> };
    access: Record<string, boolean>;
  };
};

describe.skipIf(!TEST_DATABASE_URL)("GET /api/organization/features on Postgres", () => {
  let database: typeof import("@beztack/db");
  let handler: (event: unknown) => Promise<Response>;

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    const name = new URL(url).pathname.replace(/^\//, "");
    if (!name.endsWith("_test")) {
      throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
    }
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    const [db, route, { migrate }] = await Promise.all([
      import("@beztack/db"),
      import("../routes/api/organization/features.get"),
      import("drizzle-orm/postgres-js/migrator"),
    ]);
    database = db;
    handler = route.default as unknown as typeof handler;

    await db.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await db.db.execute(sql`DROP SCHEMA public CASCADE`);
    await db.db.execute(sql`CREATE SCHEMA public`);
    await migrate(db.db, { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    await database?.db.$client.end();
  });

  beforeEach(async () => {
    const { adminTierOverride, db, plan, user } = database;
    await db.delete(adminTierOverride);
    await db.delete(plan);
    await db.delete(user);
    await db.insert(user).values({ id: "user_1", name: "Ana", email: "ana@example.com" });
  });

  type PlanOverrides = Partial<typeof database.plan.$inferInsert>;

  async function catalogRow(tier: string, overrides: PlanOverrides = {}) {
    await database.db.insert(database.plan).values({
      id: `polar_${tier}_month`,
      provider: "polar",
      canonicalTierId: tier,
      displayName: tier,
      price: 0,
      currency: "USD",
      interval: "month",
      ...overrides,
    });
  }

  async function featuresOn(tier: string, billingCadence: "monthly" | "yearly" = "monthly") {
    await database.db.insert(database.adminTierOverride).values({
      targetType: "organization",
      targetId: "org_1",
      tier,
      billingCadence: tier === "free" ? null : billingCadence,
      actorUserId: "user_1",
    });
    return (await handler({ node: { req: { headers: {} } } })).data;
  }

  it.each([
    ["free", { canAccessPro: false, canAccessUltimate: false }],
    ["basic", { canAccessPro: false, canAccessUltimate: false }],
    ["pro", { canAccessPro: true, canAccessUltimate: false }],
    ["ultimate", { canAccessPro: true, canAccessUltimate: true }],
  ])("answers what the Pricing catalog declares for %s, without storage", async (tier, access) => {
    for (const [index, id] of ["free", "basic", "pro", "ultimate"].entries()) {
      await catalogRow(id, {
        features: [`${id}_feature`],
        limits: { users: index + 10, storageBytes: 1024, storageGraceDays: 7 },
      });
    }

    const data = await featuresOn(tier);

    expect(data.membership.tier).toBe(tier);
    expect(data.features).toEqual({
      available: [`${tier}_feature`],
      limits: { users: { free: 10, basic: 11, pro: 12, ultimate: 13 }[tier] },
    });
    expect(data.access).toEqual(access);
  });

  it("answers the row of the Membership's Billing cadence", async () => {
    await catalogRow("pro", { features: ["monthly_feature"] });
    await catalogRow("pro", {
      id: "polar_pro_year",
      interval: "year",
      features: ["yearly_feature"],
    });

    expect((await featuresOn("pro", "yearly")).features.available).toEqual(["yearly_feature"]);
  });

  it("answers the default catalog's tier when the database has no row for it", async () => {
    const data = await featuresOn("basic");

    expect(data.features).toEqual({
      available: ["basic_dashboard", "up_to_5_users", "community_support", "export_data"],
      limits: { users: 5, projects: 3, apiCalls: 10_000 },
    });
  });
});
