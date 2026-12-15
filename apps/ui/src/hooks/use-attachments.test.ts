import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { VITE_API_URL: "https://api.example.test" } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => options,
}));

import { attachFile, type RecordRef, useRecordAttachments } from "./use-attachments";

type QueryOptions = {
  queryKey: unknown[];
  queryFn: () => Promise<unknown>;
  enabled: boolean;
};

const PRODUCT: RecordRef = { type: "example-product", id: "org_1" };
const FILE = {
  id: "file_1",
  kind: "product-photo",
  size: 8,
  type: "image/jpeg",
  state: "attached",
  path: "/files/file_1",
};

function queryFor(record: RecordRef | null) {
  return useRecordAttachments(record) as unknown as QueryOptions;
}

const fetchMock = vi.fn();

describe("record Attachments", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads a record's Attachments, each File through its stable link on the API", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ attachments: [{ slot: "photo", file: FILE }] })),
    );

    await expect(queryFor(PRODUCT).queryFn()).resolves.toEqual([
      { slot: "photo", file: { ...FILE, url: "https://api.example.test/files/file_1" } },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/files/attachments?recordType=example-product&recordId=org_1",
      { credentials: "include" },
    );
  });

  it("keys each record apart and asks nothing until the record is known", () => {
    expect(queryFor(PRODUCT).queryKey).not.toEqual(
      queryFor({ type: "example-product", id: "org_2" }).queryKey,
    );
    expect(queryFor(null).enabled).toBe(false);
  });

  it("attaches a File to a record's slot, replacing the slot's File", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ file: FILE })));

    await expect(
      attachFile({ fileId: "file_1", record: PRODUCT, slot: "photo", replace: true }),
    ).resolves.toEqual({ ...FILE, url: "https://api.example.test/files/file_1" });
    expect(fetchMock).toHaveBeenCalledWith("https://api.example.test/api/files/attachments", {
      credentials: "include",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileId: "file_1",
        recordType: "example-product",
        recordId: "org_1",
        slot: "photo",
        replace: true,
      }),
    });
  });
});
