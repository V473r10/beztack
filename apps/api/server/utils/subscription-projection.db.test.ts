/**
 * What an approved Payment may change, against a real Postgres: the owner of a
 * stored Subscription and the terms of a catalog plan come from SQL.
 *
 * Runs when TEST_DATABASE_URL names a throwaway database whose name ends in
 * `_test` (the schema is dropped and rebuilt from the real migrations);
 * skipped otherwise, except on CI, where it must run.
 */
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionProjectionProviderAdapter } from "./subscription-projection";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the Subscription projection tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../packages/db/drizzle");
const PRO_PRICE = 100_000;

type Modules = {
  dbModule: typeof import("@beztack/db");
  projection: typeof import("./subscription-projection");
};

function assertThrowawayDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
  }
}

describe.skipIf(!TEST_DATABASE_URL)("approved Payment follow-ups on Postgres", () => {
  let modules: Modules;

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    assertThrowawayDatabase(url);
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    const [dbModule, projection, { migrate }] = await Promise.all([
      import("@beztack/db"),
      import("./subscription-projection"),
      import("drizzle-orm/postgres-js/migrator"),
    ]);
    modules = { dbModule, projection };

    await dbModule.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await dbModule.db.execute(sql`DROP SCHEMA public CASCADE`);
    await dbModule.db.execute(sql`CREATE SCHEMA public`);
    await migrate(dbModule.db, { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    await modules?.dbModule.db.$client.end();
  });

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { db, organization, payment, plan, subscription, user, webhookLog } = modules.dbModule;
    await db.delete(webhookLog);
    await db.delete(payment);
    await db.delete(subscription);
    await db.delete(plan);
    await db.delete(organization);
    await db.delete(user);
    await db.insert(user).values([
      { id: "user_1", name: "One", email: "one@example.com" },
      { id: "user_2", name: "Two", email: "two@example.com" },
    ]);
    await db.insert(organization).values([
      { id: "org_1", name: "One", slug: "one", createdAt: new Date() },
      { id: "org_2", name: "Two", slug: "two", createdAt: new Date() },
    ]);
    await db.insert(plan).values({
      id: "plan_pro",
      provider: "mercadopago",
      providerPlanId: "mp_plan_pro",
      canonicalTierId: "pro",
      displayName: "Pro",
      price: PRO_PRICE,
      currency: "UYU",
      interval: "month",
      // Hidden after the change was accepted: its price is still known.
      visible: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function project(mode: "user" | "organization", fullAmount: number) {
    const metadata = {
      userId: "user_1",
      ...(mode === "organization" ? { organizationId: "org_1" } : {}),
      tier: "pro",
    };
    const provider: SubscriptionProjectionProviderAdapter = {
      provider: "mercadopago",
      getSubscription: async () => ({ id: "sub_new", rawStatus: "authorized", metadata }),
      getPayment: async () => ({
        id: "pay_1",
        status: "approved",
        amount: 25_000,
        currency: "UYU",
        subscriptionId: "sub_new",
        metadata: {
          ...metadata,
          fullAmount,
          previousSubscriptionId: "sub_old",
          targetPlanId: "plan_pro",
        },
      }),
      adjustSubscriptionAmount: vi.fn(async () => undefined),
      applyPlanChange: vi.fn(async () => ({ applied: true as const })),
      cancelSubscription: vi.fn(async () => undefined),
    };
    const outcome = await modules.projection.projectSubscriptionProviderEvent(
      {
        provider: "mercadopago",
        eventId: "evt_1",
        eventType: "payment.updated",
        resourceId: "pay_1",
        rawPayload: {},
      },
      {
        store: await modules.projection.createDbSubscriptionProjectionStore(),
        provider,
        subscriptionMode: mode,
      },
    );
    return { outcome, provider };
  }

  const CASES = [
    ["user", { userId: "user_1" }, { userId: "user_2" }],
    ["organization", { organizationId: "org_1" }, { organizationId: "org_2" }],
  ] as const;

  it.each(CASES)("finishes an upgrade of the same %s", async (mode, owner) => {
    const { db, subscription } = modules.dbModule;
    await db
      .insert(subscription)
      .values({ id: "sub_old", provider: "mercadopago", status: "authorized", ...owner });

    const { outcome, provider } = await project(mode, PRO_PRICE);

    expect(outcome).toMatchObject({ status: "processed", warnings: [] });
    expect(provider.cancelSubscription).toHaveBeenCalledWith("sub_old", true);
    expect(provider.adjustSubscriptionAmount).toHaveBeenCalledWith("sub_new", PRO_PRICE, "UYU");
  });

  it.each(CASES)("changes nothing it cannot verify for the %s", async (mode, _same, other) => {
    const { db, subscription } = modules.dbModule;
    await db
      .insert(subscription)
      .values({ id: "sub_old", provider: "mercadopago", status: "authorized", ...other });

    const { outcome, provider } = await project(mode, 1);

    expect(outcome.status).toBe("processed");
    expect(outcome.warnings).toHaveLength(2);
    expect(provider.cancelSubscription).not.toHaveBeenCalled();
    expect(provider.adjustSubscriptionAmount).not.toHaveBeenCalled();
  });
});
