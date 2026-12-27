import { describe, expect, it } from "vitest";
import { parseArgs } from "./args.js";

describe("parseArgs", () => {
  it("does not take a path for the value of a flag that has none", () => {
    expect(parseArgs(["accept", "--refresh", "a.ts", "--template-root", "../t", "b.ts"])).toEqual({
      positional: ["accept", "a.ts", "b.ts"],
      flags: { refresh: true, "template-root": "../t" },
    });
  });
});
