import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../../create.js";
import { runApply } from "../commands/apply.js";
import { hashContent, type Origin } from "./origin.js";
import { buildUpdatePlan } from "./planner.js";
import { writePlanReport } from "./report.js";
import { rollbackSnapshot } from "./snapshot.js";
import type { OwnershipStrategy } from "./types.js";

type Files = Record<string, string | Buffer>;

const ORIGIN = ".beztack/origin.json";
const roots: string[] = [];
let output = "";

beforeEach(() => {
  output = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    output += String(chunk);
    return true;
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function write(root: string, files: Files): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

async function tree(files: Files): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "beztack-sync-"));
  roots.push(root);
  await write(root, files);
  return root;
}

/** The origin record `create` leaves for files copied from the Template. */
function originOf(files: Files): Files {
  const entries = Object.entries(files).map(([path, content]) => {
    const hash = hashContent(content);
    return [path, { projectHash: hash, templateHash: hash }];
  });
  return {
    [ORIGIN]: JSON.stringify({ createdAt: "2026-01-01", files: Object.fromEntries(entries) }),
  };
}

async function readOriginFiles(root: string): Promise<Origin["files"]> {
  return JSON.parse(await readFile(join(root, ORIGIN), "utf-8")).files;
}

async function apply(workspaceRoot: string, templateRoot: string, dryRun = false) {
  output = "";
  await runApply({
    workspaceRoot,
    parsed: {
      positional: ["apply"],
      flags: { "template-root": templateRoot, ...(dryRun ? { "dry-run": true } : {}) },
    },
    refresh: false,
    offline: false,
  });
  return {
    snapshot: /Snapshot: (\S+)/.exec(output)?.[1] ?? "",
    report: await readFile(join(workspaceRoot, "beztack-sync-report.md"), "utf-8"),
  };
}

function plan(
  workspaceRoot: string,
  templateRoot: string,
  strategyByPath: Record<string, OwnershipStrategy> = { "**": "mixed" },
) {
  return buildUpdatePlan({
    workspaceRoot,
    templateRoot,
    manifest: {
      templateId: "beztack-core",
      currentVersion: "0.0.0",
      strategyByPath,
      appliedMigrations: [],
    },
  });
}

describe("files the Template does not have", () => {
  it("deletes text and binary files the Template removed and the project never changed", async () => {
    const old = { "old.ts": "ñ old\n", "old.png": Buffer.from([0x89, 0, 0xff, 0xfe]) };
    const workspace = await tree({ ...old, ...originOf(old) });

    const { report } = await apply(workspace, await tree({ "a.ts": "a\n" }));

    expect(existsSync(join(workspace, "old.ts"))).toBe(false);
    expect(existsSync(join(workspace, "old.png"))).toBe(false);
    expect(report).toContain("- [delete] old.ts");
  });

  it("deletes a file `create` filled in, when the project never changed it", async () => {
    const content = "APP_NAME=mine\n";
    const workspace = await tree({
      ".env.example": content,
      [ORIGIN]: JSON.stringify({
        createdAt: "2026-01-01",
        files: {
          ".env.example": {
            projectHash: hashContent(content),
            templateHash: hashContent("APP_NAME=beztack\n"),
          },
        },
      }),
    });

    await apply(workspace, await tree({ "a.ts": "a\n" }));

    expect(existsSync(join(workspace, ".env.example"))).toBe(false);
  });

  it("keeps a removed Template file the project changed, and reports a conflict", async () => {
    const workspace = await tree({ "old.ts": "my edit\n", ...originOf({ "old.ts": "old\n" }) });

    const { report } = await apply(workspace, await tree({ "a.ts": "a\n" }));

    expect(await readFile(join(workspace, "old.ts"), "utf-8")).toBe("my edit\n");
    expect(report).toMatch(/## Conflicts\n\n- old\.ts: .*Template removed/);
    expect(output).toContain("Conflicts: 1");
  });

  it.each([
    ["is not in the origin record", originOf({ "a.ts": "a\n" })],
    ["has no origin record", {}],
    ["has an unreadable origin record", { [ORIGIN]: "{ not json" }],
    ["has a broken origin entry", { [ORIGIN]: '{"createdAt":"x","files":{"mine.ts":{}}}' }],
  ])("keeps a project file when it %s", async (_case, origin: Files) => {
    const workspace = await tree({ "a.ts": "a\n", "mine.ts": "mine\n", ...origin });
    const template = await tree({ "a.ts": "a\n" });

    expect(await plan(workspace, template)).toMatchObject({
      changes: [],
      conflicts: [],
      projectOnlyFiles: ["mine.ts"],
    });
    const { report } = await apply(workspace, template);

    expect(await readFile(join(workspace, "mine.ts"), "utf-8")).toBe("mine\n");
    expect(output).toContain("Kept project-only files: 1");
    expect(output).toContain("Conflicts: 0");
    expect(report).toMatch(/## Kept project-only files\n\n- mine\.ts\n/);
    expect(report).not.toContain("[delete]");
  });

  it("leaves custom-owned paths as conflicts, even untouched ones", async () => {
    const workspace = await tree({ "own/x.ts": "x\n", ...originOf({ "own/x.ts": "x\n" }) });

    const result = await plan(workspace, await tree({}), {
      "**": "mixed",
      "own/**": "custom-owned",
    });

    expect(result.projectOnlyFiles).toEqual([]);
    expect(result.conflicts.map((change) => change.conflictReason)).toEqual([
      "custom-owned path must be reviewed manually",
    ]);
    expect(await readFile(await writePlanReport(workspace, result), "utf-8")).toContain("own/x.ts");
  });
});

describe("the origin record after apply", () => {
  const v1 = { "a.ts": "v1\n", "gone.ts": "gone\n" };

  it("records what apply wrote and deleted, so the next update starts from there", async () => {
    const workspace = await tree({ ...v1, ...originOf(v1) });
    await apply(workspace, await tree({ "a.ts": "v2\n", "added.ts": "added\n" }));

    const files = await readOriginFiles(workspace);
    expect(files["a.ts"]?.projectHash).toBe(hashContent("v2\n"));
    expect(files["added.ts"]?.templateHash).toBe(hashContent("added\n"));
    expect(files["gone.ts"]).toBeUndefined();

    // Both files are now known and untouched: a later removal deletes them.
    await apply(workspace, await tree({ "b.ts": "b\n" }));
    expect(existsSync(join(workspace, "a.ts"))).toBe(false);
    expect(existsSync(join(workspace, "added.ts"))).toBe(false);
  });

  it("keeps a project edit made after an update when the Template did not change again", async () => {
    const workspace = await tree({ ...v1, ...originOf(v1) });
    const v2 = await tree({ "a.ts": "v2\n", "added.ts": "added\n" });
    await apply(workspace, v2);
    await write(workspace, { "a.ts": "v2 mine\n", "added.ts": "added mine\n" });

    await apply(workspace, v2);

    expect(await readFile(join(workspace, "a.ts"), "utf-8")).toBe("v2 mine\n");
    expect(await readFile(join(workspace, "added.ts"), "utf-8")).toBe("added mine\n");
  });

  it("never treats a file with the project's protected zone as untouched", async () => {
    const zone = (body: string) => `// @beztack-zone:start x\n${body}\n// @beztack-zone:end x\n`;
    const files = { "z.ts": zone("template") };
    const workspace = await tree({ "z.ts": zone("mine"), ...originOf(files) });
    await apply(workspace, await tree({ "z.ts": `${zone("template")}// v2\n` }));
    expect(await readFile(join(workspace, "z.ts"), "utf-8")).toBe(`${zone("mine")}// v2\n`);

    await apply(workspace, await tree({ "a.ts": "a\n" }));

    expect(existsSync(join(workspace, "z.ts"))).toBe(true);
  });

  it("does not touch the record on a dry run, nor create or repair one", async () => {
    const template = await tree({ "a.ts": "v2\n" });
    const tracked = await tree({ ...v1, ...originOf(v1) });
    const before = await readFile(join(tracked, ORIGIN), "utf-8");
    await apply(tracked, template, true);
    expect(await readFile(join(tracked, ORIGIN), "utf-8")).toBe(before);
    expect(existsSync(join(tracked, "gone.ts"))).toBe(true);

    const without = await tree(v1);
    await apply(without, template);
    expect(existsSync(join(without, ORIGIN))).toBe(false);

    const broken = await tree({ ...v1, [ORIGIN]: "{ not json" });
    await apply(broken, template);
    expect(await readFile(join(broken, ORIGIN), "utf-8")).toBe("{ not json");
  });

  it("goes back with rollback, so the same update can be applied again", async () => {
    const workspace = await tree({ ...v1, "mine.ts": "mine\n", ...originOf(v1) });
    const before = await readFile(join(workspace, ORIGIN), "utf-8");
    const v2 = await tree({ "a.ts": "v2\n" });
    const { snapshot } = await apply(workspace, v2);

    await rollbackSnapshot(workspace, snapshot);
    expect(await readFile(join(workspace, ORIGIN), "utf-8")).toBe(before);
    expect(await readFile(join(workspace, "a.ts"), "utf-8")).toBe("v1\n");
    expect(await readFile(join(workspace, "gone.ts"), "utf-8")).toBe("gone\n");
    expect(await readFile(join(workspace, "mine.ts"), "utf-8")).toBe("mine\n");

    await apply(workspace, v2);
    expect(await readFile(join(workspace, "a.ts"), "utf-8")).toBe("v2\n");
  });
});

describe("the origin record `create` writes", () => {
  it("lists only files that came from the Template", async () => {
    const template = await tree({ "package.json": "{}\n", "a.ts": "a\n" });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: template });
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "template");
    const parent = await tree({ "my-app/notes.ts": "already here\n" });
    vi.spyOn(process, "cwd").mockReturnValue(parent);

    await createProject({
      nonInteractive: true,
      name: "my-app",
      defaultCurrency: "USD",
      defaultLocale: "en-US",
      templateSource: template,
      installDependencies: false,
      initializeModules: false,
      initializeGit: false,
    });

    const files = await readOriginFiles(join(parent, "my-app"));
    expect(Object.keys(files).sort()).toEqual(["a.ts", "package.json"]);
  });
});
