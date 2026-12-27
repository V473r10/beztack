import { existsSync } from "node:fs";
import { chmod, mkdir, readdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runRollback } from "../commands/rollback.js";
import {
  apply,
  gitInit,
  ORIGIN,
  originOf,
  printed,
  read,
  tree,
  useTemplateSyncTrees,
  write,
} from "./test-support.js";

useTemplateSyncTrees();

const V1 = { "a.ts": "v1\n", "b.ts": "v1\n" };
const V2 = { "a.ts": "v2\n", "b.ts": "v2\n" };

function rollback(workspaceRoot: string, snapshot: string, clear = false) {
  return runRollback({
    workspaceRoot,
    parsed: {
      positional: ["rollback"],
      flags: { snapshot, ...(clear ? { "clear-snapshots": true } : {}) },
    },
  });
}

async function updated(extra: Record<string, string> = {}, template: Record<string, string> = V2) {
  const workspace = await tree({ ...V1, ...extra, ...originOf(V1) });
  const { snapshot } = await apply(workspace, await tree(template));
  return { workspace, snapshot };
}

describe("two applies at the same instant", () => {
  afterEach(() => vi.useRealTimers());

  it("keep a snapshot each", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const { workspace, snapshot } = await updated();
    const second = await apply(workspace, await tree({ "a.ts": "v3\n", "b.ts": "v2\n" }));

    expect(second.snapshot).not.toBe(snapshot);
    await rollback(workspace, second.snapshot);
    expect(await read(workspace, "a.ts")).toBe("v2\n");
  });
});

describe("which snapshots rollback accepts", () => {
  it.each(["typo", ".", "..", "", "../snapshots", "file.txt", "empty", "x.partial", "link"])(
    "refuses %j before changing anything",
    async (id) => {
      const { workspace } = await updated();
      const snapshots = join(workspace, ".beztack/snapshots");
      await write(snapshots, { "file.txt": "x", "x.partial/a.ts": "half\n" });
      await mkdir(join(snapshots, "empty"));
      await symlink(await tree({ "a.ts": "elsewhere\n" }), join(snapshots, "link"));

      await expect(rollback(workspace, id)).rejects.toThrow(/snapshot/i);

      expect(await read(workspace, "a.ts")).toBe("v2\n");
      expect(await read(workspace, "b.ts")).toBe("v2\n");
    },
  );

  it("refuses a snapshot that lost a file", async () => {
    const { workspace, snapshot } = await updated();
    await rm(join(workspace, ".beztack/snapshots", snapshot, "b.ts"));

    await expect(rollback(workspace, snapshot)).rejects.toThrow(/incomplete/);

    expect(await read(workspace, "a.ts")).toBe("v2\n");
  });

  it("restores a 0.1.0 snapshot without deleting anything, and says what it cannot know", async () => {
    const workspace = await tree({ ...V2, "later.ts": "mine\n", ...originOf(V2) });
    await write(join(workspace, ".beztack/snapshots/old"), V1);

    await rollback(workspace, "old");

    expect(await read(workspace, "a.ts")).toBe("v1\n");
    expect(await read(workspace, "later.ts")).toBe("mine\n");
    expect(printed()).toMatch(/0\.1\.0[\s\S]*origin\.json/);
  });
});

describe("what rollback removes and keeps", () => {
  it("leaves files Git ignores alone in a 0.1.0 snapshot, which copied them", async () => {
    const workspace = await tree({ ...V2, ".gitignore": ".env\n", ".env": "S=2\n" });
    gitInit(workspace);
    await symlink(await tree({ "x.ts": "outside\n" }), join(workspace, "linked"));
    await write(join(workspace, ".beztack/snapshots/old"), {
      ...V1,
      ".env": "S=1\n",
      "linked/x.ts": "old\n",
    });

    await expect(rollback(workspace, "old")).rejects.toThrow(/linked is a symbolic link/);

    expect(await read(workspace, ".env")).toBe("S=2\n");
    expect(await read(workspace, "a.ts")).toBe("v1\n");
  });

  it("lists a file the update added and its new .gitignore ignores", async () => {
    const workspace = await tree({ ...V1, ...originOf(V1) });
    gitInit(workspace);
    const template = await tree({ ...V2, ".gitignore": "gen.ts\n", "gen.ts": "t\n" });
    const { snapshot } = await apply(workspace, template);
    expect(await read(workspace, "gen.ts")).toBe("t\n");

    await rollback(workspace, snapshot);

    expect(await read(workspace, "gen.ts")).toBe("t\n");
    expect(printed()).toMatch(/Kept 1 [\s\S]*gen\.ts/);
  });

  it("removes what apply added, and keeps and lists what the project created since", async () => {
    const { workspace, snapshot } = await updated(
      {},
      { ...V2, "added.ts": "t\n", "edited.ts": "t\n" },
    );
    await write(workspace, { "later.ts": "mine\n", "edited.ts": "t mine\n" });

    await rollback(workspace, snapshot);

    expect(existsSync(join(workspace, "added.ts"))).toBe(false);
    expect(existsSync(join(workspace, "beztack.template.json"))).toBe(false);
    expect(await read(workspace, "later.ts")).toBe("mine\n");
    expect(await read(workspace, "edited.ts")).toBe("t mine\n");
    expect(printed()).toContain("later.ts");
    expect(printed()).toContain("edited.ts");
  });

  it("leaves files Git ignores alone, and does not copy them", async () => {
    const workspace = await tree({
      ...V1,
      ".gitignore": ".env\n",
      ".env": "S=1\n",
      ...originOf(V1),
    });
    gitInit(workspace);
    const { snapshot } = await apply(workspace, await tree({ ...V2, ".gitignore": ".env\n" }));
    expect(existsSync(join(workspace, ".beztack/snapshots", snapshot, ".env"))).toBe(false);
    await write(workspace, { ".env": "S=2\n" });

    await rollback(workspace, snapshot);

    expect(await read(workspace, ".env")).toBe("S=2\n");
    expect(await read(workspace, "a.ts")).toBe("v1\n");
  });

  it("--clear-snapshots removes only the snapshots", async () => {
    const { workspace, snapshot } = await updated();
    await rollback(workspace, snapshot, true);
    expect(await readdir(join(workspace, ".beztack"))).toEqual(["origin.json"]);
  });
});

describe("rollback when something is in the way", () => {
  it("restores the rest, names what it could not restore, and fails", async () => {
    const { workspace, snapshot } = await updated({ "locked/x.ts": "x1\n" }, V2);
    const outside = await tree({ "o.ts": "outside\n" });
    await write(workspace, { "locked/x.ts": "x2\n" });
    await rm(join(workspace, "a.ts"));
    await write(workspace, { "a.ts/mine.ts": "mine\n" });
    await rm(join(workspace, "b.ts"));
    await symlink(join(outside, "o.ts"), join(workspace, "b.ts"));

    await expect(rollback(workspace, snapshot)).rejects.toThrow(
      new RegExp(`${snapshot}[\\s\\S]*a\\.ts[\\s\\S]*b\\.ts`),
    );

    expect(await read(workspace, "locked/x.ts")).toBe("x1\n");
    expect(await read(workspace, "a.ts/mine.ts")).toBe("mine\n");
    expect(await read(outside, "o.ts")).toBe("outside\n");
  });

  it("restores read-only files and a read-only origin.json", async () => {
    const { workspace, snapshot } = await updated();
    await chmod(join(workspace, "a.ts"), 0o444);
    await chmod(join(workspace, ORIGIN), 0o444);

    await rollback(workspace, snapshot);

    expect(await read(workspace, "a.ts")).toBe("v1\n");
    expect(await read(workspace, ORIGIN)).toBe(originOf(V1)[ORIGIN]);
  });

  it("goes on past a folder it cannot read", async () => {
    const { workspace, snapshot } = await updated({ "closed/x.ts": "x\n" });
    await chmod(join(workspace, "closed"), 0o000);

    await expect(rollback(workspace, snapshot)).rejects.toThrow(/closed/);
    await chmod(join(workspace, "closed"), 0o755);

    expect(await read(workspace, "a.ts")).toBe("v1\n");
  });

  it("clears an empty folder where a file belongs", async () => {
    const { workspace, snapshot } = await updated();
    await rm(join(workspace, "a.ts"));
    await mkdir(join(workspace, "a.ts/empty"), { recursive: true });

    await rollback(workspace, snapshot);

    expect(await read(workspace, "a.ts")).toBe("v1\n");
  });

  it("names the snapshot when apply fails, after putting everything back", async () => {
    const workspace = await tree({
      ...V1,
      "ro/c.ts": "v1\n",
      ...originOf({ ...V1, "ro/c.ts": "v1\n" }),
    });
    await chmod(join(workspace, "ro"), 0o555);

    await expect(
      apply(workspace, await tree({ ...V2, "added.ts": "t\n", "ro/c.ts": "v2\n" })),
    ).rejects.toThrow(/snapshot \d{4}-/i);
    await chmod(join(workspace, "ro"), 0o755);

    expect(await read(workspace, "a.ts")).toBe("v1\n");
    expect(existsSync(join(workspace, "added.ts"))).toBe(false);
    expect(await read(workspace, ORIGIN)).toBe(originOf({ ...V1, "ro/c.ts": "v1\n" })[ORIGIN]);
  });
});
