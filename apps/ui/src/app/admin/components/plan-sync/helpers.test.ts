import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { VITE_API_URL: "http://api.test" } }));

import { ApiError } from "@/lib/api-client";
import { priceInputToMinorUnits, storageLimitPreview, storageLimitWarning } from "./helpers";

describe("priceInputToMinorUnits", () => {
  it.each([
    { input: "9", currency: "USD", minor: 900 },
    { input: "9.99", currency: "USD", minor: 999 },
    { input: "390", currency: "UYU", minor: 39_000 },
    { input: "1500", currency: "JPY", minor: 1500 },
    { input: "1.5", currency: "KWD", minor: 1500 },
    { input: "0.29", currency: "usd", minor: 29 },
  ])("reads $input $currency as $minor minor units", ({ input, currency, minor }) => {
    expect(priceInputToMinorUnits(input, currency)).toBe(minor);
  });

  it.each(["", "abc", "0", "-5", "0.001"])("rejects %j as a price", (input) => {
    expect(priceInputToMinorUnits(input, "USD")).toBeNull();
  });

  it("rejects an unknown currency instead of guessing its decimals", () => {
    expect(priceInputToMinorUnits("9", "XXXX")).toBeNull();
    expect(priceInputToMinorUnits("9", "")).toBeNull();
  });
});

describe("storageLimitPreview", () => {
  const preview = {
    owners: [
      {
        owner: { type: "organization", id: "org_1" },
        usedBytes: 30,
        quotaBytes: 10,
        excessBytes: 20,
      },
    ],
    excessBytes: 20,
  };

  it("reads the preview a lowered storage limit answers before it is confirmed", () => {
    const error = new ApiError("Confirm to save it.", {
      statusCode: 409,
      data: { code: "storage_limit_confirmation_required", preview },
    });

    expect(storageLimitPreview(error)).toEqual(preview);
  });

  it.each([
    new Error("network down"),
    new ApiError("Plan is out-of-sync", { statusCode: 409 }),
    new ApiError("Bad", { statusCode: 400, data: { code: "other", preview } }),
  ])("is null for any other failure", (error) => {
    expect(storageLimitPreview(error)).toBeNull();
  });
});

describe("storageLimitWarning", () => {
  const MIB = 1024 ** 2;
  const over = (id: string, excessBytes: number) => ({
    owner: { type: "organization" as const, id },
    usedBytes: excessBytes + MIB,
    quotaBytes: MIB,
    excessBytes,
  });

  it("tells how many File owners would go over their quota, and by how much in total", () => {
    expect(
      storageLimitWarning(
        { owners: [over("org_1", 2 * MIB), over("org_2", MIB)], excessBytes: 3 * MIB },
        "en",
      ),
    ).toBe("2 File owners would go over their storage quota, by 3 MB in total.");
    expect(storageLimitWarning({ owners: [over("org_1", MIB)], excessBytes: MIB }, "en")).toBe(
      "1 File owner would go over their storage quota, by 1 MB in total.",
    );
  });

  it("says when nobody would go over", () => {
    expect(storageLimitWarning({ owners: [], excessBytes: 0 }, "en")).toBe(
      "No File owner would go over their storage quota.",
    );
  });
});
