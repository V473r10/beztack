import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAGIC_LINK_EXPIRY_MINUTES } from "./magic-link-expiry";

const SECONDS_PER_MINUTE = 60;
const EXPIRES_IN = /const MAGIC_LINK_EXPIRES_IN = ([\d\s*]+);/;

describe("MAGIC_LINK_EXPIRY_MINUTES", () => {
  // The copy names this number ("expires in 15 minutes"); the API decides it.
  it("matches the link lifetime the API sets", () => {
    const authConfig = readFileSync(
      path.resolve(__dirname, "../../../api/server/utils/auth-config.ts"),
      "utf8",
    );
    const [, expression] = authConfig.match(EXPIRES_IN) ?? [];
    const seconds = (expression ?? "")
      .split("*")
      .map((factor) => Number(factor.trim()))
      .reduce((product, factor) => product * factor, 1);

    expect(seconds / SECONDS_PER_MINUTE).toBe(MAGIC_LINK_EXPIRY_MINUTES);
  });
});
