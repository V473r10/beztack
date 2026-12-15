import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilesError } from "../domain/files/contract";

const mocks = vi.hoisted(() => ({
  readBody: vi.fn(),
  requireAuth: vi.fn(),
  requestUpload: vi.fn(),
}));

vi.mock("h3", () => ({
  createError(input: { data?: unknown; statusCode?: number; statusMessage?: string }) {
    return Object.assign(new Error(input.statusMessage ?? "Error"), input);
  },
  defineEventHandler(handler: unknown) {
    return handler;
  },
  readBody: mocks.readBody,
}));
vi.mock("@/server/utils/membership", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/server/domain/files", async () => ({
  ...(await import("../domain/files/contract")),
  files: { requestUpload: mocks.requestUpload },
}));

async function handler() {
  return (await import("../routes/api/files/uploads/index.post")).default as (
    event: unknown,
  ) => Promise<unknown>;
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
}

describe("POST /api/files/uploads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({
      user: { id: "user_1" },
      session: { activeOrganizationId: "org_1" },
    });
  });

  it("requests an upload for the signed-in caller and their Active organization", async () => {
    mocks.readBody.mockResolvedValue({ kind: "product-photo", size: 120, type: "image/png" });
    const expiresAt = new Date("2026-12-06T12:05:00.000Z");
    mocks.requestUpload.mockResolvedValue({
      uploadId: "up_1",
      expiresAt,
      link: { method: "PUT", url: "https://blob.example/staging/up_1" },
    });

    const response = await (await handler())({});

    expect(mocks.requestUpload).toHaveBeenCalledWith({
      actor: { userId: "user_1", activeOrganizationId: "org_1" },
      kind: "product-photo",
      size: 120,
      type: "image/png",
    });
    expect(response).toEqual({
      uploadId: "up_1",
      expiresAt: expiresAt.toISOString(),
      link: { method: "PUT", url: "https://blob.example/staging/up_1" },
    });
  });

  it("answers a refusal with its status, message and code", async () => {
    mocks.readBody.mockResolvedValue({ kind: "product-photo", size: 120, type: "image/png" });
    mocks.requestUpload.mockRejectedValue(
      new FilesError("organization_required", "Create an organization first."),
    );

    const error = await refusal((await handler())({}));

    expect(error).toMatchObject({
      statusCode: 409,
      statusMessage: "Create an organization first.",
      data: { code: "organization_required" },
    });
  });

  it("refuses a malformed request with 400", async () => {
    mocks.readBody.mockResolvedValue({ kind: "product-photo", size: "big" });

    const error = await refusal((await handler())({}));

    expect(error).toMatchObject({ statusCode: 400 });
    expect(mocks.requestUpload).not.toHaveBeenCalled();
  });
});
