/**
 * Removing a member and changing a role, on the real better-auth config (`createAuth`, with its
 * organization plugin) and Postgres. This is the contract the UI's member hooks rely on: which id
 * better-auth takes, and the code it answers when it refuses.
 *
 * Runs when TEST_DATABASE_URL names a throwaway database whose name ends in `_test` (the schema is
 * dropped and rebuilt from the real migrations); skipped otherwise, except on CI, where it must run.
 */
import { resolve } from "node:path";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuth } from "./auth-config";

// The production Organization access reads only its App admin allowlist from the env.
vi.mock("@/env", () => ({ env: { APP_ADMIN_EMAILS: "" } }));

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required on CI for the organization member tests");
}

const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../packages/db/drizzle");
const PASSWORD = "correct-horse-battery-staple";

type Role = "owner" | "admin" | "member";
type Person = { userId: string; memberId: string; headers: Headers };

function assertThrowawayDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to reset "${name}": TEST_DATABASE_URL must name a *_test database`);
  }
}

describe.skipIf(!TEST_DATABASE_URL)("organization members on Postgres", () => {
  let dbModule: typeof import("@beztack/db");
  let access: typeof import("../domain/organization-access").organizationAccess;
  let auth: ReturnType<typeof createAuth>;
  let organizationId: string;
  let owner: Person;
  let admin: Person;
  let member: Person;

  beforeAll(async () => {
    const url = TEST_DATABASE_URL as string;
    assertThrowawayDatabase(url);
    // @beztack/db opens its client from DATABASE_URL when first imported.
    process.env.DATABASE_URL = url;
    dbModule = await import("@beztack/db");
    access = (await import("../domain/organization-access")).organizationAccess;
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");

    await dbModule.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await dbModule.db.execute(sql`DROP SCHEMA public CASCADE`);
    await dbModule.db.execute(sql`CREATE SCHEMA public`);
    await migrate(dbModule.db, { migrationsFolder: MIGRATIONS_FOLDER });

    auth = createAuth({
      database: drizzleAdapter(dbModule.db, { provider: "pg", schema: dbModule.schema }),
      appName: "beztack-test",
      appUrl: "https://app.example.test",
      corsOrigins: "",
      appAdminEmails: [],
      sendEmail: async () => undefined,
    });
  });

  afterAll(async () => {
    await dbModule?.db.$client.end();
  });

  async function signUp(name: string): Promise<{ userId: string; headers: Headers }> {
    const { headers, response } = await auth.api.signUpEmail({
      body: { email: `${name}@example.test`, password: PASSWORD, name },
      returnHeaders: true,
    });
    const cookie = headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    return { userId: response.user.id, headers: new Headers({ cookie }) };
  }

  async function join(name: string, role: Role): Promise<Person> {
    const person = await signUp(name);
    const added = await auth.api.addMember({
      body: { userId: person.userId, organizationId, role },
    });
    await auth.api.setActiveOrganization({ headers: person.headers, body: { organizationId } });
    return { ...person, memberId: (added as { id: string }).id };
  }

  beforeEach(async () => {
    // The compromised-password check asks a public service; answer "not found" here.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ABCDE:0", { headers: { "content-type": "text/plain" } })),
    );
    await dbModule.db.delete(dbModule.schema.organization);
    await dbModule.db.delete(dbModule.schema.user);

    const founder = await signUp("owner");
    const organization = await auth.api.createOrganization({
      headers: founder.headers,
      body: { name: "Acme", slug: "acme" },
    });
    organizationId = (organization as { id: string }).id;
    owner = { ...founder, memberId: (await membersSeenBy(founder))[0].id };
    admin = await join("admin", "admin");
    member = await join("member", "member");
  });
  afterEach(() => vi.unstubAllGlobals());

  async function membersSeenBy({ headers }: Pick<Person, "headers">) {
    const { members } = await auth.api.listMembers({ headers, query: { organizationId } });
    return members;
  }

  const roles = async () =>
    Object.fromEntries((await membersSeenBy(owner)).map(({ userId, role }) => [userId, role]));

  const remove = (by: Person, memberIdOrEmail: string) =>
    auth.api.removeMember({ headers: by.headers, body: { organizationId, memberIdOrEmail } });

  const setRole = (by: Person, memberId: string, role: Role) =>
    auth.api.updateMemberRole({ headers: by.headers, body: { organizationId, memberId, role } });

  const refusal = (code: string) => ({ body: { code } });

  it("removes a member by member id and refuses their user id", async () => {
    await expect(remove(owner, member.userId)).rejects.toMatchObject(refusal("MEMBER_NOT_FOUND"));
    expect(await roles()).toHaveProperty(member.userId);

    await remove(owner, member.memberId);
    expect(await roles()).not.toHaveProperty(member.userId);
  });

  it("changes a role by member id and refuses their user id", async () => {
    await expect(setRole(owner, member.userId, "admin")).rejects.toMatchObject(
      refusal("MEMBER_NOT_FOUND"),
    );
    expect(await roles()).toMatchObject({ [member.userId]: "member" });

    await setRole(owner, member.memberId, "admin");
    expect(await roles()).toMatchObject({ [member.userId]: "admin" });
  });

  it("does not let an admin act on an owner or name one", async () => {
    await expect(setRole(admin, owner.memberId, "member")).rejects.toMatchObject(
      refusal("YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER"),
    );
    await expect(setRole(admin, member.memberId, "owner")).rejects.toMatchObject(
      refusal("YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER"),
    );
    await expect(remove(admin, owner.memberId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      auth.api.createInvitation({
        headers: admin.headers,
        body: { organizationId, email: "new@example.test", role: "owner" },
      }),
    ).rejects.toMatchObject(refusal("YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE"));

    expect(await roles()).toMatchObject({ [owner.userId]: "owner", [member.userId]: "member" });
  });

  it("does not let a member remove anyone or change a role", async () => {
    await expect(remove(member, admin.memberId)).rejects.toMatchObject(
      refusal("YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER"),
    );
    await expect(setRole(member, member.memberId, "admin")).rejects.toMatchObject(
      refusal("YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER"),
    );
  });

  it("keeps the only owner, and lets one of two leave", async () => {
    await expect(remove(owner, owner.memberId)).rejects.toMatchObject(
      refusal("YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER"),
    );
    await expect(setRole(owner, owner.memberId, "member")).rejects.toMatchObject(
      refusal("YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER"),
    );

    await setRole(owner, admin.memberId, "owner");
    await remove(admin, owner.memberId);
    expect((await membersSeenBy(admin)).map(({ userId }) => userId).sort()).toEqual(
      [admin.userId, member.userId].sort(),
    );
  });

  it("refuses a removed member's next requests, with the session they already had", async () => {
    const actor = { id: member.userId, email: "member@example.test", role: "user" };
    await expect(access.requireMember(actor, organizationId)).resolves.toMatchObject({
      role: "member",
    });

    await remove(owner, member.memberId);

    await expect(access.requireMember(actor, organizationId)).rejects.toThrow();
    await expect(membersSeenBy(member)).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      auth.api.listOrganizationTeams({ headers: member.headers, query: { organizationId } }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(auth.api.getFullOrganization({ headers: member.headers })).rejects.toMatchObject(
      refusal("USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION"),
    );
    // That refusal also clears the Active organization of the session.
    const session = await auth.api.getSession({ headers: member.headers });
    expect(session?.session.activeOrganizationId ?? null).toBeNull();
  });
});
