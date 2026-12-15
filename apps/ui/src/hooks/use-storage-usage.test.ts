import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { VITE_API_URL: "https://api.example.test" } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => options,
}));

import { type StorageUsageOwner, useStorageUsage } from "./use-storage-usage";

type QueryOptions = {
  queryKey: unknown[];
  queryFn: () => Promise<unknown>;
  enabled: boolean;
};

function queryFor(owner: StorageUsageOwner | null) {
  return useStorageUsage(owner) as unknown as QueryOptions;
}

/** What `GET /api/files/storage` answers. */
function apiResponse(body: Record<string, unknown>) {
  return new Response(
    JSON.stringify({
      owner: { type: "user", id: "user_1" },
      usedBytes: 0,
      quotaBytes: 1024,
      contributions: [{ source: "tier", tierId: "free", bytes: 1024 }],
      ...body,
    }),
  );
}

const fetchMock = vi.fn();

describe("useStorageUsage", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the user's personal storage", async () => {
    fetchMock.mockResolvedValue(apiResponse({ usedBytes: 512, quotaBytes: 1024 }));

    await expect(queryFor({ type: "user" }).queryFn()).resolves.toEqual({
      usedBytes: 512,
      quotaBytes: 1024,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/files/storage?owner=user",
      {
        credentials: "include",
      },
    );
  });

  it("reads the Active organization's storage", async () => {
    fetchMock.mockResolvedValue(apiResponse({ usedBytes: 2048, quotaBytes: 4096 }));

    await expect(
      queryFor({ type: "organization", organizationId: "org_1" }).queryFn(),
    ).resolves.toEqual({ usedBytes: 2048, quotaBytes: 4096 });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/files/storage?owner=organization",
      { credentials: "include" },
    );
  });

  it("keeps an unlimited Storage quota as null", async () => {
    fetchMock.mockResolvedValue(apiResponse({ usedBytes: 10, quotaBytes: null }));

    await expect(queryFor({ type: "user" }).queryFn()).resolves.toEqual({
      usedBytes: 10,
      quotaBytes: null,
    });
  });

  it("keys each organization apart, and apart from the user", () => {
    const user = queryFor({ type: "user" }).queryKey;
    const orgOne = queryFor({ type: "organization", organizationId: "org_1" }).queryKey;
    const orgTwo = queryFor({ type: "organization", organizationId: "org_2" }).queryKey;

    expect(orgOne).not.toEqual(orgTwo);
    expect(orgOne).not.toEqual(user);
  });

  it("asks nothing until the File owner is known", () => {
    expect(queryFor(null).enabled).toBe(false);
    expect(queryFor({ type: "user" }).enabled).toBe(true);
  });

  it("fails when the API refuses, so the card never shows a made-up zero", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 403 }));

    await expect(
      queryFor({ type: "organization", organizationId: "org_1" }).queryFn(),
    ).rejects.toThrow();
  });
});
