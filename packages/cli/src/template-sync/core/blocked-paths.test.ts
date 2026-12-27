import { existsSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rollbackSnapshot } from "./snapshot.js";
import {
  apply,
  gitInit,
  originOf,
  printed,
  read,
  tree,
  useTemplateSyncTrees,
} from "./test-support.js";

useTemplateSyncTrees();

describe("paths apply must not write to", () => {
  it("keeps a file Git ignores that the Template also ships, as a conflict", async () => {
    const workspace = await tree({
      ".gitignore": "local.ts\nsame.ts\n",
      "local.ts": "mine\n",
      "same.ts": "t\n",
    });
    gitInit(workspace);
    const template = await tree({
      ".gitignore": "local.ts\nsame.ts\n",
      "local.ts": "template\n",
      "same.ts": "t\n",
    });

    const { report } = await apply(workspace, template);

    expect(await read(workspace, "local.ts")).toBe("mine\n");
    expect(report).toMatch(/## Conflicts\n\n- local\.ts: .*Git ignores/);
    expect(printed()).toContain("Conflicts: 1");
    expect(report).not.toContain("same.ts");
  });

  it("never writes through a symbolic link, to a file or in a parent folder", async () => {
    const outside = await tree({ "real.ts": "outside\n" });
    const workspace = await tree({ "x.ts": "x\n" });
    await symlink(join(outside, "real.ts"), join(workspace, "link.ts"));
    await symlink(join(outside, "nowhere.ts"), join(workspace, "dangling.ts"));
    await symlink(outside, join(workspace, "dir"));

    const { report } = await apply(
      workspace,
      await tree({
        "link.ts": "t\n",
        "dangling.ts": "t\n",
        "dir/deep/new.ts": "t\n",
        "x.ts": "x\n",
      }),
    );

    expect(await read(outside, "real.ts")).toBe("outside\n");
    expect(existsSync(join(outside, "nowhere.ts"))).toBe(false);
    expect(existsSync(join(outside, "deep"))).toBe(false);
    expect(report.match(/symbolic link/g)).toHaveLength(3);
    expect(printed()).toContain("Conflicts: 3");
  });
});

describe("a path that changes between file and folder", () => {
  it("follows the Template when only untouched Template files are in the way, and rolls back", async () => {
    const old = { "x/a.ts": "a\n", "y.ts": "y\n" };
    const workspace = await tree({ ...old, ...originOf(old) });
    await mkdir(join(workspace, "x/empty"));

    const { snapshot } = await apply(
      workspace,
      await tree({ x: "now a file\n", "y.ts/z.ts": "z\n" }),
    );

    expect(await read(workspace, "x")).toBe("now a file\n");
    expect(await read(workspace, "y.ts/z.ts")).toBe("z\n");

    const result = await rollbackSnapshot(workspace, snapshot);
    expect(result.failed).toEqual([]);
    expect(await read(workspace, "x/a.ts")).toBe("a\n");
    expect(await read(workspace, "y.ts")).toBe("y\n");
  });

  it("reports a conflict when the project has its own files there", async () => {
    const workspace = await tree({ "x/mine.ts": "mine\n", y: "mine\n", ...originOf({}) });

    await apply(workspace, await tree({ x: "file\n", "y/z.ts": "z\n" }));

    expect(await read(workspace, "x/mine.ts")).toBe("mine\n");
    expect(await read(workspace, "y")).toBe("mine\n");
    expect(printed()).toContain("Conflicts: 2");
  });
});

describe("protected zones", () => {
  const zone = (body: string) => `// @beztack-zone:start x\n${body}\n// @beztack-zone:end x\n`;

  it("keeps the characters of a zone as they are", async () => {
    const workspace = await tree({
      "z.ts": zone("price('$&', '$1')"),
      ...originOf({ "z.ts": zone("t") }),
    });
    await apply(workspace, await tree({ "z.ts": `${zone("t")}// v2\n` }));
    expect(await read(workspace, "z.ts")).toBe(`${zone("price('$&', '$1')")}// v2\n`);
  });

  it("keeps the file when the Template dropped the zone, and plan and apply agree", async () => {
    const workspace = await tree({ "z.ts": zone("mine") });

    const { report } = await apply(workspace, await tree({ "z.ts": "no zone\n" }));

    expect(await read(workspace, "z.ts")).toBe(zone("mine"));
    expect(report).toMatch(/## Conflicts\n\n- z\.ts: .*'x'/);
    expect(printed()).toContain("Conflicts: 1");
  });
});
