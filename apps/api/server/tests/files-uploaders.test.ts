import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesError } from "../domain/files/contract";

const mocks = vi.hoisted(() => ({
  getQuery: vi.fn(),
  getRouterParam: vi.fn(),
  purgeUploaderFiles: vi.fn(),
  readBody: vi.fn(),
  requireAuth: vi.fn(),
  trashUploaderFiles: vi.fn(),
  uploaderFiles: vi.fn(),
  uploaders: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getQuery: mocks.getQuery,
  getRouterParam: mocks.getRouterParam,
  readBody: mocks.readBody,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/domain/files", async () => ({
  ...(await import("../domain/files/contract")),
  files: {
    purgeUploaderFiles: mocks.purgeUploaderFiles,
    trashUploaderFiles: mocks.trashUploaderFiles,
    uploaderFiles: mocks.uploaderFiles,
    uploaders: mocks.uploaders,
  },
}));

type Handler = (event: unknown) => Promise<unknown>;

const ACTOR = { userId: "user_admin", activeOrganizationId: "org_1" };
const ANA = { uploaderId: "user_ana", formerMember: true, fileCount: 2, totalSize: 300 };

async function handler(route: string) {
  return (await import(`../routes/api/files/uploaders/${route}`)).default as Handler;
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getQuery.mockReturnValue({});
  mocks.getRouterParam.mockReturnValue("user_ana");
  mocks.readBody.mockResolvedValue(undefined);
  mocks.requireAuth.mockResolvedValue({
    user: { id: "user_admin" },
    session: { activeOrganizationId: "org_1" },
  });
});

describe("GET /api/files/uploaders", () => {
  it("lists the Active organization's Uploaders for the caller", async () => {
    mocks.uploaders.mockResolvedValue([ANA]);

    const response = await (await handler("index.get.ts"))({});

    expect(mocks.uploaders).toHaveBeenCalledWith({ actor: ACTOR, formerMembers: false });
    expect(response).toEqual({ uploaders: [ANA] });
  });

  it("filters to former members with ?former=true", async () => {
    mocks.getQuery.mockReturnValue({ former: "true" });
    mocks.uploaders.mockResolvedValue([ANA]);

    await (
      await handler("index.get.ts")
    )({});

    expect(mocks.uploaders).toHaveBeenCalledWith({ actor: ACTOR, formerMembers: true });
  });

  it("answers a member who is not an admin with 403 and the code", async () => {
    mocks.uploaders.mockRejectedValue(
      new FilesError("organization_admin_required", "Only an organization admin can."),
    );

    const error = await refusal((await handler("index.get.ts"))({}));

    expect(error).toMatchObject({
      statusCode: 403,
      data: { code: "organization_admin_required" },
    });
  });

  it("refuses an anonymous caller before touching Files", async () => {
    mocks.requireAuth.mockRejectedValue(
      Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
    );

    const error = await refusal((await handler("index.get.ts"))({}));

    expect(error).toMatchObject({ statusCode: 401 });
    expect(mocks.uploaders).not.toHaveBeenCalled();
  });
});

describe("GET /api/files/uploaders/<userId>", () => {
  it("lists that Uploader's Files", async () => {
    const listed = { ...ANA, files: [] };
    mocks.uploaderFiles.mockResolvedValue(listed);

    const response = await (await handler("[userId].get.ts"))({});

    expect(mocks.uploaderFiles).toHaveBeenCalledWith({ actor: ACTOR, uploaderId: "user_ana" });
    expect(response).toEqual(listed);
  });
});

describe("POST /api/files/uploaders/<userId>/trash", () => {
  it("trashes that Uploader's Files and reports the ones left", async () => {
    const outcome = { trashedFiles: 2, refused: [] };
    mocks.trashUploaderFiles.mockResolvedValue(outcome);

    const response = await (await handler("[userId]/trash.post.ts"))({});

    expect(mocks.trashUploaderFiles).toHaveBeenCalledWith({
      actor: ACTOR,
      uploaderId: "user_ana",
    });
    expect(response).toEqual(outcome);
  });
});

describe("POST /api/files/uploaders/<userId>/purge", () => {
  it("purges with the caller's confirmation", async () => {
    mocks.readBody.mockResolvedValue({ confirm: true });
    const outcome = { purgedFiles: 1, freedSize: 100 };
    mocks.purgeUploaderFiles.mockResolvedValue(outcome);

    const response = await (await handler("[userId]/purge.post.ts"))({});

    expect(mocks.purgeUploaderFiles).toHaveBeenCalledWith({
      actor: ACTOR,
      uploaderId: "user_ana",
      confirm: true,
    });
    expect(response).toEqual(outcome);
  });

  it("passes a missing confirmation on as none, for Files to refuse", async () => {
    mocks.purgeUploaderFiles.mockRejectedValue(
      new FilesError("purge_confirmation_required", "Confirm first."),
    );

    const error = await refusal((await handler("[userId]/purge.post.ts"))({}));

    expect(mocks.purgeUploaderFiles).toHaveBeenCalledWith({
      actor: ACTOR,
      uploaderId: "user_ana",
      confirm: false,
    });
    expect(error).toMatchObject({
      statusCode: 400,
      data: { code: "purge_confirmation_required" },
    });
  });
});
