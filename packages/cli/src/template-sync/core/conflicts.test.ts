import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runResolve } from "../commands/resolve.js";
import { runRollback } from "../commands/rollback.js";
import { hashContent } from "./origin.js";
import {
  apply,
  type Files,
  gitInit,
  oldOriginOf,
  ORIGIN,
  originOf,
  printed,
  read,
  readOriginRecord,
  templateWithHistory,
  tree,
  useTemplateSyncTrees,
  write,
} from "./test-support.js";
import type { OwnershipStrategy } from "./types.js";

useTemplateSyncTrees();

const V1 = { "a.ts": "v1\n", "b.ts": "v1\n", "dir/c.ts": "v1\n" };
const V2 = { "a.ts": "v2\n", "b.ts": "v2\n", "dir/c.ts": "v2\n" };

function resolve(
  decision: "accept" | "keep",
  workspaceRoot: string,
  templateRoot: string,
  ...paths: string[]
) {
  return runResolve({
    decision,
    workspaceRoot,
    paths,
    templateRoot,
    refresh: false,
    dryRun: false,
  });
}

function policy(strategyByPath: Record<string, OwnershipStrategy>): Files {
  return { "beztack.template.json": JSON.stringify({ strategyByPath }) };
}

const zone = (body: string) => `// @beztack-zone:start x\n${body}\n// @beztack-zone:end x\n`;

describe("a file both sides changed", () => {
  it.each([
    ["a record by this version", originOf(V1)],
    ["a record by 0.1.0", oldOriginOf(V1)],
    ["a template-owned rule", { ...originOf(V1), ...policy({ "**": "template-owned" }) }],
  ])("keeps the project's content as a conflict, with %s", async (_case, extra: Files) => {
    const workspace = await tree({ ...V1, "a.ts": "mine\n", ...extra });

    const { report } = await apply(workspace, await templateWithHistory(V1, V2));

    expect(await read(workspace, "a.ts")).toBe("mine\n");
    expect(await read(workspace, "b.ts")).toBe("v2\n");
    expect(report).toMatch(/## Conflicts\n[\s\S]*- a\.ts: .*both/);
    expect(printed()).toContain("Conflicts: 1");
  });

  it("counts what `create` filled in as the project's", async () => {
    const workspace = await tree({
      "routes.ts": "generated\n",
      [ORIGIN]: JSON.stringify({
        version: 2,
        createdAt: "2026-01-01",
        files: {
          "routes.ts": {
            projectHash: hashContent("generated\n"),
            templateHash: hashContent("template\n"),
          },
        },
      }),
    });

    await apply(workspace, await tree({ "routes.ts": "template v2\n" }));

    expect(await read(workspace, "routes.ts")).toBe("generated\n");
    expect(printed()).toContain("Conflicts: 1");
  });

  it("merges a file whose only edits are inside its protected zones", async () => {
    const files = { "in.ts": zone("t"), "out.ts": zone("t") };
    const workspace = await tree({
      "in.ts": zone("mine"),
      "out.ts": `${zone("mine")}// also mine\n`,
      ...originOf(files),
    });
    const template = await tree({
      "in.ts": `${zone("t")}// v2\n`,
      "out.ts": `${zone("t")}// v2\n`,
    });

    await apply(workspace, template);

    expect(await read(workspace, "in.ts")).toBe(`${zone("mine")}// v2\n`);
    expect(await read(workspace, "out.ts")).toBe(`${zone("mine")}// also mine\n`);
    expect(printed()).toContain("Conflicts: 1");
  });
});

describe("a project without a usable origin record", () => {
  it("keeps and reports every file that differs, and starts a record from what matches", async () => {
    const workspace = await tree({ "a.ts": "mine\n", "b.ts": "v2\n" });

    const { report, snapshot } = await apply(workspace, await tree(V2));

    expect(await read(workspace, "a.ts")).toBe("mine\n");
    expect(await read(workspace, "dir/c.ts")).toBe("v2\n");
    expect(report).toMatch(/- a\.ts: .*no record/);
    const { files } = await readOriginRecord(workspace);
    expect(Object.keys(files).sort()).toEqual(["b.ts", "dir/c.ts"]);

    await runRollback({
      workspaceRoot: workspace,
      parsed: { positional: [], flags: { snapshot } },
    });
    expect(existsSync(join(workspace, ORIGIN))).toBe(false);
  });

  it("keeps a record it cannot read as it is, and says so", async () => {
    const workspace = await tree({ "a.ts": "mine\n", [ORIGIN]: "{ not json" });
    const template = await tree(V2);

    const { report } = await apply(workspace, template);

    expect(await read(workspace, "a.ts")).toBe("mine\n");
    expect(await read(workspace, ORIGIN)).toBe("{ not json");
    expect(report).toContain("cannot be read");
    await expect(resolve("keep", workspace, template, "a.ts")).rejects.toThrow(/cannot be read/);
  });
});

describe("a record by 0.1.0, which also lists the project's own files", () => {
  const files = { "own.ts": "mine\n", "t.ts": "v1\n" };

  it("does not replace an own file when the Template ships that path later", async () => {
    const workspace = await tree({ ...files, ...oldOriginOf(files) });
    const template = await templateWithHistory(
      { "t.ts": "v1\n" },
      { "own.ts": "t\n", "t.ts": "v2\n" },
    );

    for (let time = 0; time < 2; time += 1) {
      const { report } = await apply(workspace, template);
      expect(await read(workspace, "own.ts")).toBe("mine\n");
      expect(report).toContain("- own.ts: ");
    }
    expect(await read(workspace, "t.ts")).toBe("v2\n");
  });

  it("replaces nothing when the Template's history is not there to tell, and says so", async () => {
    const workspace = await tree({ ...files, ...oldOriginOf(files) });
    const { report } = await apply(workspace, await tree({ "own.ts": "t\n", "t.ts": "v2\n" }));
    expect(await read(workspace, "own.ts")).toBe("mine\n");
    expect(await read(workspace, "t.ts")).toBe("v1\n");
    expect(report).toMatch(/history/);
  });

  it("does not settle those with a folder while the history is missing, only by name", async () => {
    const mine = { ...files, "edited.ts": "mine\n" };
    const workspace = await tree({ ...mine, ...oldOriginOf(files) });
    const next = { "own.ts": "t\n", "t.ts": "v2\n", "edited.ts": "v2\n" };
    const withoutHistory = await tree(next);

    await resolve("keep", workspace, withoutHistory, ".");
    expect(printed()).toContain("Kept yours: 1");
    expect(printed()).toMatch(/Left out: 2 .*history/);
    await expect(resolve("keep", workspace, withoutHistory, ".")).rejects.toThrow(/history/);
    await resolve("keep", workspace, withoutHistory, "own.ts");

    await apply(workspace, await templateWithHistory({ "t.ts": "v1\n" }, next));
    expect(await read(workspace, "t.ts")).toBe("v2\n");
    expect(await read(workspace, "own.ts")).toBe("mine\n");
    expect(printed()).toContain("Conflicts: 0");
  });
});

describe("the report", () => {
  it("gives commands that use the same Template", async () => {
    const template = await tree(V2);
    const { report } = await apply(await tree({ "a.ts": "mine\n" }), template);
    expect(report).toContain(`template accept <path> --template-root "${template}"`);
    expect(report).toContain(`template keep <path> --template-root "${template}"`);
  });
});

describe("a Template file the project removed", () => {
  it("stays out, and becomes a conflict only when the Template changes it", async () => {
    const workspace = await tree({ ...V1, ...originOf(V1) });
    await rm(join(workspace, "a.ts"));

    await apply(workspace, await tree(V1));
    expect(existsSync(join(workspace, "a.ts"))).toBe(false);
    expect(printed()).toContain("Conflicts: 0");

    const { report } = await apply(workspace, await tree(V2));
    expect(existsSync(join(workspace, "a.ts"))).toBe(false);
    expect(report).toMatch(/- a\.ts: .*project removed/);
  });
});

describe("template keep", () => {
  it("stops reporting a file until the Template changes it again", async () => {
    const workspace = await tree({ ...V1, "a.ts": "mine\n", "b.ts": "mine\n", ...originOf(V1) });
    const v2 = await tree(V2);
    await apply(workspace, v2);

    await resolve("keep", workspace, v2, "a.ts");
    await apply(workspace, v2);
    expect(await read(workspace, "a.ts")).toBe("mine\n");
    expect(printed()).toContain("Conflicts: 1");

    const { report } = await apply(workspace, await tree({ ...V2, "a.ts": "v3\n" }));
    expect(await read(workspace, "a.ts")).toBe("mine\n");
    expect(report).toContain("- a.ts: ");
  });

  it("works on every kind of conflict", async () => {
    const workspace = await tree({
      "gone.ts": "mine\n",
      "own/x.ts": "mine\n",
      "own/only.ts": "mine\n",
      "ignored.ts": "mine\n",
      "zone.ts": zone("mine"),
      ".gitignore": "ignored.ts\n",
      ...originOf({ "gone.ts": "v1\n", "removed.ts": "v1\n", "own/x.ts": "v1\n" }),
      ...policy({ "**": "mixed", "own/**": "custom-owned" }),
    });
    gitInit(workspace);
    const template = await tree({
      "removed.ts": "v2\n",
      "own/x.ts": "v2\n",
      "own/new.ts": "v2\n",
      "ignored.ts": "t\n",
      "zone.ts": "no zone\n",
      ".gitignore": "ignored.ts\n",
    });
    await apply(workspace, template);
    expect(printed()).toContain("Conflicts: 6");

    await resolve("keep", workspace, template, ".", "own/new.ts");
    await apply(workspace, template);

    expect(printed()).toContain("Conflicts: 0");
    expect(await read(workspace, "gone.ts")).toBe("mine\n");
    expect(await read(workspace, "own/x.ts")).toBe("mine\n");
    expect(existsSync(join(workspace, "own/new.ts"))).toBe(false);
    expect(existsSync(join(workspace, "removed.ts"))).toBe(false);
  });

  it("starts a record in a project that has none, and leaves pending updates pending", async () => {
    const workspace = await tree({ "a.ts": "mine\n" });
    const template = await tree({ "a.ts": "v2\n", "new.ts": "n\n" });

    await resolve("keep", workspace, template, ".");
    expect(existsSync(join(workspace, "new.ts"))).toBe(false);
    await apply(workspace, template);

    expect(printed()).toContain("Conflicts: 0");
    expect(await read(workspace, "new.ts")).toBe("n\n");
  });
});

describe("template accept", () => {
  it("takes the Template's version of the named paths only, and can be rolled back", async () => {
    const mine = { "a.ts": "mine\n", "dir/c.ts": "mine\n", "b.ts": "mine\n" };
    const workspace = await tree({ ...mine, ...originOf(V1) });

    await resolve("accept", workspace, await tree(V2), "./a.ts", "dir/");

    expect(await read(workspace, "a.ts")).toBe("v2\n");
    expect(await read(workspace, "dir/c.ts")).toBe("v2\n");
    expect(await read(workspace, "b.ts")).toBe("mine\n");
    expect(printed()).toContain("Conflicts left: 1");

    const snapshot = /Snapshot: (\S+)/.exec(printed())?.[1] ?? "";
    await runRollback({
      workspaceRoot: workspace,
      parsed: { positional: [], flags: { snapshot } },
    });
    expect(await read(workspace, "a.ts")).toBe("mine\n");
  });

  it("deletes a changed file the Template removed, and brings back one the project removed", async () => {
    const workspace = await tree({
      "gone.ts": "mine\n",
      ...originOf({ "gone.ts": "v1\n", "back.ts": "v1\n" }),
    });

    await resolve("accept", workspace, await tree({ "back.ts": "v2\n" }), ".");

    expect(existsSync(join(workspace, "gone.ts"))).toBe(false);
    expect(await read(workspace, "back.ts")).toBe("v2\n");
  });

  it("takes the rest but fails for a file Git ignores, which no snapshot holds", async () => {
    const workspace = await tree({ "a.ts": "mine\n", "i.ts": "mine\n", ".gitignore": "i.ts\n" });
    gitInit(workspace);
    const template = await tree({ "a.ts": "t\n", "i.ts": "t\n", ".gitignore": "i.ts\n" });

    await expect(resolve("accept", workspace, template, ".")).rejects.toThrow(/i\.ts: .*Git/);

    expect(await read(workspace, "a.ts")).toBe("t\n");
    expect(await read(workspace, "i.ts")).toBe("mine\n");
  });

  it("takes a custom-owned file only when it is named, not with its folder", async () => {
    const theme = "apps/ui/src/theme.css";
    const workspace = await tree({ [theme]: "mine\n", "apps/a.ts": "mine\n" });
    const template = await tree({ [theme]: "t\n", "apps/a.ts": "t\n" });

    await resolve("accept", workspace, template, "apps");
    expect(await read(workspace, "apps/a.ts")).toBe("t\n");
    expect(await read(workspace, theme)).toBe("mine\n");

    await resolve("accept", workspace, template, theme);
    expect(await read(workspace, theme)).toBe("t\n");
  });

  it("changes nothing when a path has no conflict, or none is given", async () => {
    const workspace = await tree({ "a.ts": "mine\n", ...originOf(V1) });
    const v2 = await tree(V2);
    await expect(resolve("accept", workspace, v2, "a.ts", "typo.ts")).rejects.toThrow(/typo\.ts/);
    await expect(resolve("accept", workspace, v2)).rejects.toThrow(/path/);
    expect(await read(workspace, "a.ts")).toBe("mine\n");
  });
});

describe("the Sync policy the Template shipped with 0.1.0", () => {
  it("is respected, and the report names the rule that holds unchanged files back", async () => {
    const files = { "apps/x.ts": "v1\n", "apps/y.ts": "v1\n" };
    const workspace = await tree({
      ...files,
      "apps/y.ts": "mine\n",
      ...oldOriginOf(files),
      ...policy({ "packages/**": "template-owned", "apps/**": "custom-owned", "**": "mixed" }),
    });
    const template = await templateWithHistory(files, {
      "apps/x.ts": "v2\n",
      "apps/y.ts": "v2\n",
      "apps/z.ts": "z\n",
    });

    const { report } = await apply(workspace, template);
    expect(await read(workspace, "apps/x.ts")).toBe("v1\n");
    expect(printed()).toContain('"apps/**": "custom-owned" holds back 2');
    expect(report).toContain('"apps/**": "custom-owned" holds back 2');

    await resolve("keep", workspace, template, ".");
    expect(printed()).toMatch(/Left out: 2.*"apps\/\*\*": "custom-owned"/);
    await expect(resolve("keep", workspace, template, "apps")).rejects.toThrow(/held back/);

    await write(workspace, policy({ "**": "mixed" }));
    await apply(workspace, template);
    expect(await read(workspace, "apps/x.ts")).toBe("v2\n");
    expect(await read(workspace, "apps/y.ts")).toBe("mine\n");
    expect(await read(workspace, "apps/z.ts")).toBe("z\n");
  });
});
