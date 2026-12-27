/**
 * Which Subscription a Membership comes from, read from a real Postgres.
 *
 * `subscription-projection.test.ts` proves the rules on an in-memory store; this
 * proves the production store answers them. Runs when TEST_DATABASE_URL names a
 * throwaway database whose name ends in `_test` (the schema is dropped and rebuilt
 * from the real migrations); skipped otherwise, except on CI, where it must run.
 */
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the Subscription projection tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../packages/db/drizzle");

describe.skipIf(!TEST_DATABASE_URL)("Subscription projection store on Postgres", () => {
  let dbModule: typeof import("@beztack/db");
  let store: import("./subscription-projection").SubscriptionProjectionStore;

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    const name = new URL(url).pathname.replace(/^\//, "");
    if (!name.endsWith("_test")) {
      throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
    }
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    const [db, { createDbSubscriptionProjectionStore }, { migrate }] = await Promise.all([
      import("@beztack/db"),
      import("./subscription-projection"),
      import("drizzle-orm/postgres-js/migrator"),
    ]);
    dbModule = db;
    await db.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await db.db.execute(sql`DROP SCHEMA public CASCADE`);
    await db.db.execute(sql`CREATE SCHEMA public`);
    await migrate(db.db, { migrationsFolder: MIGRATIONS_FOLDER });
    store = await createDbSubscriptionProjectionStore();
  });

  afterAll(async () => {
    await dbModule?.db.$client.end();
  });

  it("finds the Subscription a user's or an organization's Membership comes from", async () => {
    const { db, organization, subscription, user } = dbModule;
    const metadata = { tier: "ultimate", previousSubscriptionId: "sub_old" };
    await db.insert(user).values([
      { id: "user_1", name: "User", email: "user@example.com", subscriptionId: "sub_new" },
      { id: "user_free", name: "Free", email: "free@example.com" },
    ]);
    await db.insert(organization).values({
      id: "org_1",
      name: "Org",
      slug: "org",
      createdAt: new Date(),
      subscriptionId: "sub_unknown",
    });
    await db.insert(subscription).values({
      id: "sub_new",
      provider: "mercadopago",
      status: "authorized",
      userId: "user_1",
      metadata,
    });

    await expect(store.findMembershipSubscription({ type: "user", id: "user_1" })).resolves.toEqual(
      { id: "sub_new", status: "authorized", metadata },
    );
    await expect(
      store.findMembershipSubscription({ type: "organization", id: "org_1" }),
    ).resolves.toEqual({ id: "sub_unknown", status: null, metadata: null });
    await expect(
      store.findMembershipSubscription({ type: "user", id: "user_free" }),
    ).resolves.toBeNull();
  });
});
