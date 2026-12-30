/**
 * The Plan change routes sell the same plans as checkout (BZ-214), with the
 * real catalog queries, sale rule and Plan change module over Postgres. Faked:
 * the Payment provider, auth and the HTTP framework.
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
  throw new Error("TEST_DATABASE_URL is required on CI for the Plan change sale rule tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../packages/db/drizzle");
const DAY_MS = 86_400_000;

const mocks = vi.hoisted(() => ({
  provider: { current: null as unknown },
  body: { current: null as unknown },
  env: {
    APP_ADMIN_EMAILS: "",
    MERCADO_PAGO_APPLICATION_ID: "",
    PAYMENT_PROVIDER: "polar",
    SUBSCRIPTION_MODE: "user",
  },
}));

vi.mock("h3", () => ({
  createError(input: { message?: string; statusMessage?: string }) {
    return Object.assign(new Error(input.message ?? input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  readBody: () => Promise.resolve(mocks.body.current),
}));
vi.mock("@/env", () => ({ env: mocks.env }));
vi.mock("@/lib/payments", () => ({
  ensurePaymentProvider: () => Promise.resolve(mocks.provider.current),
}));
vi.mock("@/server/utils/membership", () => ({
  requireAuth: () =>
    Promise.resolve({ user: { id: "user_1", email: "buyer@example.com" }, session: {} }),
}));

type Handler = (event: unknown) => Promise<Record<string, unknown>>;
type ProviderName = "mercadopago" | "polar";

describe.skipIf(!TEST_DATABASE_URL)("Plan changes follow checkout's sale rule", () => {
  let database: typeof import("@beztack/db");
  let routes: Record<"preview" | "accept", Handler>;
  const updateSubscription = vi.fn();
  const createSubscription = vi.fn();

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    const name = new URL(url).pathname.replace(/^\//, "");
    if (!name.endsWith("_test")) {
      throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
    }
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    const [db, preview, accept, { migrate }] = await Promise.all([
      import("@beztack/db"),
      import("../routes/api/subscriptions/plan-change/preview.post"),
      import("../routes/api/subscriptions/plan-change/accept.post"),
      import("drizzle-orm/postgres-js/migrator"),
    ]);
    database = db;
    routes = { preview: preview.default as Handler, accept: accept.default as Handler };

    await db.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await db.db.execute(sql`DROP SCHEMA public CASCADE`);
    await db.db.execute(sql`CREATE SCHEMA public`);
    await migrate(db.db, { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    await database?.db.$client.end();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    updateSubscription.mockResolvedValue({ id: "sub_1" });
    createSubscription.mockResolvedValue({
      id: "sub_2",
      metadata: { initPoint: "https://provider.example/pay" },
    });
    const { db, pendingPlanChange, plan, subscription, user } = database;
    await db.delete(pendingPlanChange);
    await db.delete(subscription);
    await db.delete(plan);
    await db.delete(user);
    await db.insert(user).values({ id: "user_1", name: "Buyer", email: "buyer@example.com" });
  });

  type PlanOverrides = Partial<typeof database.plan.$inferInsert>;

  /** A subscriber on `basic`, and a `target` plan ranked above it. */
  async function arrange(
    provider: ProviderName,
    plans: { basic?: PlanOverrides; target?: PlanOverrides },
    listed = ["prod_basic", "prod_target"],
  ) {
    const { db, plan, subscription } = database;
    const row = (id: string, tier: string, displayOrder: number, overrides?: PlanOverrides) => ({
      id: `plan_${id}`,
      provider,
      providerPlanId: `prod_${id}`,
      canonicalTierId: tier,
      displayName: id,
      price: displayOrder * 1000,
      currency: "USD",
      interval: "month",
      intervalCount: 1,
      displayOrder,
      ...overrides,
    });
    await db
      .insert(plan)
      .values([row("basic", "basic", 1, plans.basic), row("target", "pro", 2, plans.target)]);
    await db
      .insert(subscription)
      .values({ id: "sub_1", provider, status: "active", userId: "user_1" });

    mocks.env.PAYMENT_PROVIDER = provider;
    mocks.provider.current = {
      provider,
      capabilities: {
        cadenceChange: false,
        planUpgrade: true,
        proratedUpgrade: provider === "polar",
      },
      createSubscription,
      updateSubscription,
      getProduct: (id: string) => Promise.resolve({ id }),
      listProducts: () => Promise.resolve(listed.map((id) => ({ id }))),
      listSubscriptions: () =>
        Promise.resolve([
          {
            id: "sub_1",
            status: "active",
            productId: "prod_basic",
            customerId: "user_1",
            currentPeriodStart: new Date(Date.now() - 15 * DAY_MS),
            currentPeriodEnd: new Date(Date.now() + 15 * DAY_MS),
            metadata: {
              tier: "basic",
              userId: "user_1",
              billingInterval: "month",
              billingFrequency: 1,
            },
          },
        ]),
    };
    mocks.body.current = {
      targetPricingCatalogPlanId: "plan_target",
      targetBillingCadence: "monthly",
    };
  }

  const PROVIDERS: ProviderName[] = ["mercadopago", "polar"];
  const ROUTES = ["preview", "accept"] as const;
  const CASES = PROVIDERS.flatMap((provider) => ROUTES.map((route) => ({ provider, route })));

  describe.each(CASES)("$route on $provider", ({ provider, route }) => {
    it.each<[string, PlanOverrides, string, number]>([
      ["coming soon", { soon: true }, "plan_coming_soon", 409],
      ["of tier custom", { canonicalTierId: "custom" }, "plan_not_for_sale", 400],
      ["of tier free", { canonicalTierId: "free", price: 0 }, "plan_not_for_sale", 400],
      ["unlinked", { providerPlanId: null }, "plan_not_for_sale", 400],
      ["hidden", { visible: false }, "plan_not_for_sale", 400],
      ["inactive", { status: "inactive" }, "plan_not_for_sale", 400],
    ])("refuses a target that is %s", async (_name, target, code, statusCode) => {
      await arrange(provider, { target });

      await expect(routes[route]({})).rejects.toMatchObject({ statusCode, data: { code } });
      expect(createSubscription).not.toHaveBeenCalled();
      expect(updateSubscription).not.toHaveBeenCalled();
    });

    it("refuses a target the provider no longer lists", async () => {
      await arrange(provider, {}, ["prod_basic"]);

      await expect(routes[route]({})).rejects.toMatchObject({
        statusCode: 400,
        data: { code: "plan_not_for_sale" },
      });
    });

    it.each<[string, PlanOverrides]>([
      ["hidden", { visible: false }],
      ["inactive", { status: "inactive" }],
      ["coming soon", { soon: true }],
      ["of tier custom", { canonicalTierId: "custom" }],
    ])("lets a subscriber leave a plan that is %s", async (_name, basic) => {
      await arrange(provider, { basic }, ["prod_target"]);

      const response = await routes[route]({});

      expect(response.planChangePreview ?? response.planChangeAcceptance).toMatchObject({
        direction: "upgrade",
      });
    });
  });
});
