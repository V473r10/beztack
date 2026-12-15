import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { uploadFile } from "./use-file-upload";

vi.mock("@/env", () => ({
  env: { VITE_API_URL: "https://api.example.test" },
}));

const LINK = { method: "PUT" as const, url: "https://blob.example/staging/up_1" };
const FILE = { id: "file_1", path: "/files/file_1", size: 4, type: "image/png" };

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("uploadFile", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("requests a link, sends the bytes with progress, then completes the upload", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadId: "up_1", expiresAt: "x", link: LINK }))
      .mockResolvedValueOnce(json(200, { file: FILE }));
    const sendBytes = vi.fn(async (_link, _file, onProgress: (fraction: number) => void) => {
      onProgress(0.5);
      onProgress(1);
    });
    const progress: number[] = [];
    const photo = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });

    const file = await uploadFile(photo, {
      kind: "product-photo",
      onProgress: (fraction) => progress.push(fraction),
      sendBytes,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.example.test/api/files/uploads");
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({
      kind: "product-photo",
      size: 4,
      type: "image/png",
    });
    expect(sendBytes).toHaveBeenCalledWith(LINK, photo, expect.any(Function));
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://api.example.test/api/files/uploads/up_1/complete",
    );
    expect(progress).toEqual([0.5, 1]);
    expect(file).toEqual({ ...FILE, url: "https://api.example.test/files/file_1" });
  });

  it("resolves a relayed upload's relative link against the API", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, { uploadId: "up_1", link: { method: "PUT", url: "/api/files/uploads/up_1" } }),
      )
      .mockResolvedValueOnce(json(200, { file: FILE }));
    const sendBytes = vi.fn(async () => undefined);
    const photo = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });

    await uploadFile(photo, { kind: "product-photo", sendBytes });

    expect(sendBytes).toHaveBeenCalledWith(
      { method: "PUT", url: "https://api.example.test/api/files/uploads/up_1" },
      photo,
      expect.any(Function),
    );
  });

  it("sends no bytes when the upload is refused, and surfaces the refusal", async () => {
    fetchMock.mockResolvedValueOnce(
      json(413, {
        statusMessage: "Product photos can be up to 5 MB; this file is 6 MB.",
        data: { code: "file_too_large" },
      }),
    );
    const sendBytes = vi.fn();
    const photo = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });

    const error = await uploadFile(photo, { kind: "product-photo", sendBytes }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      message: "Product photos can be up to 5 MB; this file is 6 MB.",
      data: { code: "file_too_large" },
    });
    expect(sendBytes).not.toHaveBeenCalled();
  });
});
