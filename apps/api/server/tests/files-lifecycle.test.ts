import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesError } from "../domain/files/contract";

const mocks = vi.hoisted(() => ({
  getRouterParam: vi.fn(),
  purge: vi.fn(),
  readBody: vi.fn(),
  requireAuth: vi.fn(),
  restore: vi.fn(),
  trash: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getRouterParam: mocks.getRouterParam,
  readBody: mocks.readBody,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/domain/files", async () => ({
  ...(await import("../domain/files/contract")),
  files: { purge: mocks.purge, restore: mocks.restore, trash: mocks.trash },
}));

type Handler = (event: unknown) => Promise<unknown>;

const ACTOR = { userId: "user_1", activeOrganizationId: "org_1" };
const FILE = { id: "file_1", path: "/files/file_1", state: "trashed" };

async function handler(action: "trash" | "restore" | "purge") {
  return (await import(`../routes/api/files/[id]/${action}.post.ts`)).default as Handler;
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
  mocks.getRouterParam.mockReturnValue("file_1");
  mocks.readBody.mockResolvedValue(undefined);
  mocks.requireAuth.mockResolvedValue({
    user: { id: "user_1" },
    session: { activeOrganizationId: "org_1" },
  });
});

describe.each(["trash", "restore"] as const)("POST /api/files/<id>/%s", (action) => {
  it("acts for the signed-in caller and returns the File's new state", async () => {
    mocks[action].mockResolvedValue(FILE);

    const response = await (await handler(action))({});

    expect(mocks[action]).toHaveBeenCalledWith({ actor: ACTOR, fileId: "file_1" });
    expect(response).toEqual({ file: FILE });
  });

  it("answers a refusal with its status, message and code", async () => {
    mocks[action].mockRejectedValue(
      new FilesError("file_not_found", "This file is not available."),
    );

    const error = await refusal((await handler(action))({}));

    expect(error).toMatchObject({ statusCode: 404, data: { code: "file_not_found" } });
  });

  it("refuses an anonymous caller before touching Files", async () => {
    mocks.requireAuth.mockRejectedValue(
      Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
    );

    const error = await refusal((await handler(action))({}));

    expect(error).toMatchObject({ statusCode: 401 });
    expect(mocks[action]).not.toHaveBeenCalled();
  });
});

describe("POST /api/files/<id>/purge", () => {
  it("purges with the caller's confirmation", async () => {
    mocks.readBody.mockResolvedValue({ confirm: true });
    mocks.purge.mockResolvedValue(undefined);

    const response = await (await handler("purge"))({});

    expect(mocks.purge).toHaveBeenCalledWith({ actor: ACTOR, fileId: "file_1", confirm: true });
    expect(response).toEqual({ purged: true });
  });

  it("passes a missing confirmation on as none, for Files to refuse", async () => {
    mocks.purge.mockRejectedValue(
      new FilesError("purge_confirmation_required", "Confirm that you want to delete this file."),
    );

    const error = await refusal((await handler("purge"))({}));

    expect(mocks.purge).toHaveBeenCalledWith({ actor: ACTOR, fileId: "file_1", confirm: false });
    expect(error).toMatchObject({
      statusCode: 400,
      data: { code: "purge_confirmation_required" },
    });
  });
});
