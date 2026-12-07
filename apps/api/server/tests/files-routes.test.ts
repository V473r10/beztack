import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesError } from "../domain/files/contract";

const mocks = vi.hoisted(() => ({
  completeUpload: vi.fn(),
  getRequestHeader: vi.fn(),
  getRouterParam: vi.fn(),
  readRawBody: vi.fn(),
  requireAuth: vi.fn(),
  resolveLink: vi.fn(),
  sendRedirect: vi.fn(),
  sendStream: vi.fn(),
  setResponseHeader: vi.fn(),
  setResponseStatus: vi.fn(),
  writeStagedUpload: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  getRequestHeader: mocks.getRequestHeader,
  getRouterParam: mocks.getRouterParam,
  readRawBody: mocks.readRawBody,
  sendRedirect: mocks.sendRedirect,
  sendStream: mocks.sendStream,
  setResponseHeader: mocks.setResponseHeader,
  setResponseStatus: mocks.setResponseStatus,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/domain/files", async () => ({
  ...(await import("../domain/files/contract")),
  files: {
    completeUpload: mocks.completeUpload,
    resolveLink: mocks.resolveLink,
    writeStagedUpload: mocks.writeStagedUpload,
  },
}));

type Handler = (event: unknown) => Promise<unknown>;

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
  mocks.getRouterParam.mockReturnValue("id_1");
  mocks.requireAuth.mockResolvedValue({
    user: { id: "user_1" },
    session: { activeOrganizationId: "org_2" },
  });
});

describe("POST /api/files/uploads/:id/complete", () => {
  async function handler() {
    return (await import("../routes/api/files/uploads/[id]/complete.post")).default as Handler;
  }

  it("completes the caller's upload and returns the File without its storage key", async () => {
    const file = { id: "file_1", path: "/files/file_1", state: "pending" };
    mocks.completeUpload.mockResolvedValue(file);

    const response = await (await handler())({});

    expect(mocks.completeUpload).toHaveBeenCalledWith({
      actor: { userId: "user_1", activeOrganizationId: "org_2" },
      uploadId: "id_1",
    });
    expect(response).toEqual({ file });
  });

  it("refuses a second completion with 409", async () => {
    mocks.completeUpload.mockRejectedValue(
      new FilesError("upload_already_completed", "This upload is already finished."),
    );

    expect(await refusal((await handler())({}))).toMatchObject({
      statusCode: 409,
      data: { code: "upload_already_completed" },
    });
  });
});

describe("PUT /api/files/uploads/:id", () => {
  async function handler() {
    return (await import("../routes/api/files/uploads/[id].put")).default as Handler;
  }

  it("relays the declared length, the type and the bytes on demand", async () => {
    mocks.getRequestHeader.mockImplementation((_event: unknown, name: string) =>
      name === "content-type" ? "image/png" : "3",
    );
    mocks.readRawBody.mockResolvedValue(Buffer.from([1, 2, 3]));
    mocks.writeStagedUpload.mockImplementation(
      async (input: { readBody: () => Promise<Uint8Array> }) => {
        expect(await input.readBody()).toEqual(new Uint8Array([1, 2, 3]));
      },
    );

    await (
      await handler()
    )({});

    expect(mocks.writeStagedUpload).toHaveBeenCalledWith({
      uploadId: "id_1",
      size: 3,
      type: "image/png",
      readBody: expect.any(Function),
    });
    expect(mocks.setResponseStatus).toHaveBeenCalledWith({}, 204);
  });

  it("never reads the body when the upload is refused", async () => {
    mocks.getRequestHeader.mockImplementation((_event: unknown, name: string) =>
      name === "content-type" ? "image/png" : "3",
    );
    mocks.writeStagedUpload.mockRejectedValue(
      new FilesError("upload_not_relayed", "This upload does not go through Beztack."),
    );

    expect(await refusal((await handler())({}))).toMatchObject({ statusCode: 404 });
    expect(mocks.readRawBody).not.toHaveBeenCalled();
  });

  it("refuses a body without a length", async () => {
    mocks.getRequestHeader.mockReturnValue(undefined);

    expect(await refusal((await handler())({}))).toMatchObject({ statusCode: 411 });
    expect(mocks.readRawBody).not.toHaveBeenCalled();
  });
});

describe("GET /files/:id", () => {
  async function handler() {
    return (await import("../routes/files/[id].get")).default as Handler;
  }

  it("redirects a Public File to its storage URL, cached at the edge for a minute", async () => {
    mocks.resolveLink.mockResolvedValue({ type: "redirect", url: "https://blob.example/orgs/x" });

    await (
      await handler()
    )({});

    expect(mocks.setResponseHeader).toHaveBeenCalledWith(
      {},
      "Cache-Control",
      "public, max-age=60, s-maxage=60",
    );
    expect(mocks.sendRedirect).toHaveBeenCalledWith({}, "https://blob.example/orgs/x", 302);
  });

  it("answers a placeholder picture for a Public File whose owner's Files are read-only", async () => {
    mocks.resolveLink.mockResolvedValue({ type: "placeholder" });

    const body = await (await handler())({});

    expect(body).toMatch(/^<svg /);
    expect(mocks.setResponseHeader).toHaveBeenCalledWith({}, "Content-Type", "image/svg+xml");
    expect(mocks.sendRedirect).not.toHaveBeenCalled();
  });

  it("answers 404 for a File that is not available", async () => {
    mocks.resolveLink.mockRejectedValue(new FilesError("file_not_found", "Not available."));

    expect(await refusal((await handler())({}))).toMatchObject({ statusCode: 404 });
  });
});
