import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFilesTestModule, testImage } from "../domain/files/testing";
import { createAuth } from "./auth-config";

/**
 * Deleting a File owner: Better Auth's `beforeDelete` hooks trash its Files
 * and, for a user, replace them as Uploader with a pseudonym. Runs the real
 * better-auth config on the in-memory adapter, with the Files module on its
 * in-memory world reading the same memberships.
 */

const PASSWORD = "correct-horse-battery-staple";
const PHOTO = await testImage("jpeg");

type MemoryDb = Record<string, Record<string, unknown>[]>;

function setup() {
  const db: MemoryDb = {
    user: [],
    session: [],
    account: [],
    verification: [],
    twoFactor: [],
    organization: [],
    member: [],
    invitation: [],
    team: [],
    teamMember: [],
  };
  // Membership checks read better-auth's own member rows, which its memory
  // adapter replaces on every write.
  const files = createFilesTestModule({
    memberships: () =>
      (db.member ?? []) as Array<{ userId: string; organizationId: string; role: string }>,
  });
  const auth = createAuth({
    database: memoryAdapter(db),
    appName: "beztack-test",
    appUrl: "https://app.example.test",
    corsOrigins: "",
    appAdminEmails: [],
    sendEmail: async () => undefined,
    personalOrganizationOnSignup: true,
    files,
  });
  return { auth, db, files };
}

type TestAuth = ReturnType<typeof setup>["auth"];

async function signUp(auth: TestAuth, email: string, name: string) {
  const { headers, response } = await auth.api.signUpEmail({
    body: { email, password: PASSWORD, name },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
  const requestHeaders = new Headers({ cookie });
  const [organization] = await auth.api.listOrganizations({ headers: requestHeaders });
  if (!organization) {
    throw new Error("expected a Personal organization");
  }
  return {
    headers: requestHeaders,
    userId: response.user.id,
    organizationId: organization.id,
  };
}

async function deleteUser(auth: TestAuth, userId: string) {
  const { internalAdapter } = await auth.$context;
  await internalAdapter.deleteUser(userId);
}

describe("deleting an organization", () => {
  it("trashes every File it owns, and the daily purge removes them after 30 days", async () => {
    const { auth, files } = setup();
    const ana = await signUp(auth, "ana@example.test", "Ana");
    const actor = { userId: ana.userId, activeOrganizationId: ana.organizationId };
    const photo = await files.upload(actor, "product-photo", PHOTO, "image/jpeg");
    const avatar = await files.upload(actor, "avatar", PHOTO, "image/jpeg");

    await auth.api.deleteOrganization({
      body: { organizationId: ana.organizationId },
      headers: ana.headers,
    });

    await expect(files.resolveLink(photo.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect((await files.resolveLink(avatar.id)).type).toBe("redirect");
    files.advance(30 * 24 * 60 * 60 * 1000 + 1);
    expect(await files.purgeExpiredTrash()).toEqual({ purgedFiles: 1 });
  });

  it("is refused when its Files cannot be trashed, so no File is left behind", async () => {
    const { auth, db, files } = setup();
    const ana = await signUp(auth, "ana@example.test", "Ana");
    vi.spyOn(files, "organizationDeleted").mockRejectedValue(new Error("registry down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      auth.api.deleteOrganization({
        body: { organizationId: ana.organizationId },
        headers: ana.headers,
      }),
    ).rejects.toThrow();

    expect(db.organization?.map((row) => row.id)).toContain(ana.organizationId);
  });
});

describe("deleting a user", () => {
  it("trashes their own Files and leaves their uploads to an organization under a pseudonym", async () => {
    const { auth, files } = setup();
    const ana = await signUp(auth, "ana@example.test", "Ana");
    const bruno = await signUp(auth, "bruno@example.test", "Bruno");
    await auth.api.addMember({
      body: { userId: ana.userId, organizationId: bruno.organizationId, role: "member" },
    });
    const inBrunos = { userId: ana.userId, activeOrganizationId: bruno.organizationId };
    const photo = await files.upload(inBrunos, "product-photo", PHOTO, "image/jpeg");
    const avatar = await files.upload(inBrunos, "avatar", PHOTO, "image/jpeg");

    await deleteUser(auth, ana.userId);

    await expect(files.resolveLink(avatar.id)).rejects.toMatchObject({ code: "file_not_found" });
    expect((await files.resolveLink(photo.id)).type).toBe("redirect");
    const admin = { userId: bruno.userId, activeOrganizationId: bruno.organizationId };
    expect(await files.uploaders({ actor: admin, formerMembers: true })).toEqual([
      {
        uploaderId: "former-member-1",
        formerMember: true,
        fileCount: 1,
        totalSize: PHOTO.byteLength,
      },
    ]);
  });
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("ABCDE:0", { headers: { "content-type": "text/plain" } })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
