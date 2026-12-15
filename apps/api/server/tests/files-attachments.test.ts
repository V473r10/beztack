import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesError } from "../domain/files/contract";

const mocks = vi.hoisted(() => ({
  attach: vi.fn(),
  attachments: vi.fn(),
  detach: vi.fn(),
  getQuery: vi.fn(),
  readBody: vi.fn(),
  requireAuth: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getQuery: mocks.getQuery,
  readBody: mocks.readBody,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/domain/files", async () => ({
  ...(await import("../domain/files/contract")),
  files: { attach: mocks.attach, attachments: mocks.attachments, detach: mocks.detach },
}));

type Handler = (event: unknown) => Promise<unknown>;

const ACTOR = { userId: "user_1", activeOrganizationId: "org_1" };
const FILE = { id: "file_1", path: "/files/file_1", state: "attached" };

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
  mocks.requireAuth.mockResolvedValue({
    user: { id: "user_1" },
    session: { activeOrganizationId: "org_1" },
  });
});

describe("GET /api/files/attachments", () => {
  async function handler() {
    return (await import("../routes/api/files/attachments/index.get")).default as Handler;
  }

  it("lists a record's Attachments for the signed-in caller", async () => {
    mocks.getQuery.mockReturnValue({ recordType: "example-product", recordId: "org_1" });
    mocks.attachments.mockResolvedValue([{ slot: "photo", file: FILE }]);

    const response = await (await handler())({});

    expect(mocks.attachments).toHaveBeenCalledWith({
      actor: ACTOR,
      record: { type: "example-product", id: "org_1" },
    });
    expect(response).toEqual({ attachments: [{ slot: "photo", file: FILE }] });
  });

  it("answers 400 without a record", async () => {
    mocks.getQuery.mockReturnValue({ recordType: "example-product" });

    const error = await refusal((await handler())({}));

    expect(error).toMatchObject({ statusCode: 400 });
    expect(mocks.attachments).not.toHaveBeenCalled();
  });
});

describe("POST /api/files/attachments", () => {
  async function handler() {
    return (await import("../routes/api/files/attachments/index.post")).default as Handler;
  }

  it("attaches a File to a record, replacing the slot's File when asked", async () => {
    mocks.readBody.mockResolvedValue({
      fileId: "file_1",
      recordType: "example-product",
      recordId: "org_1",
      slot: "photo",
      replace: true,
    });
    mocks.attach.mockResolvedValue(FILE);

    const response = await (await handler())({});

    expect(mocks.attach).toHaveBeenCalledWith({
      actor: ACTOR,
      fileId: "file_1",
      record: { type: "example-product", id: "org_1" },
      slot: "photo",
      replace: true,
    });
    expect(response).toEqual({ file: FILE });
  });

  it("answers a refusal with its status, message and code", async () => {
    mocks.readBody.mockResolvedValue({
      fileId: "file_1",
      recordType: "example-product",
      recordId: "org_1",
      slot: "photo",
    });
    mocks.attach.mockRejectedValue(
      new FilesError("file_owner_mismatch", "This file belongs to another organization or user."),
    );

    const error = await refusal((await handler())({}));

    expect(error).toMatchObject({
      statusCode: 403,
      statusMessage: "This file belongs to another organization or user.",
      data: { code: "file_owner_mismatch" },
    });
  });
});

describe("DELETE /api/files/attachments", () => {
  async function handler() {
    return (await import("../routes/api/files/attachments/index.delete")).default as Handler;
  }

  it("removes one Attachment and returns the File's new state", async () => {
    mocks.getQuery.mockReturnValue({
      fileId: "file_1",
      recordType: "example-product",
      recordId: "org_1",
      slot: "photo",
    });
    mocks.detach.mockResolvedValue({ ...FILE, state: "trashed" });

    const response = await (await handler())({});

    expect(mocks.detach).toHaveBeenCalledWith({
      actor: ACTOR,
      fileId: "file_1",
      record: { type: "example-product", id: "org_1" },
      slot: "photo",
    });
    expect(response).toEqual({ file: { ...FILE, state: "trashed" } });
  });
});
