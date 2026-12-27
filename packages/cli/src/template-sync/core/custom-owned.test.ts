import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyUpdatePlan } from "./apply-update.js";
import { buildUpdatePlan } from "./planner.js";
import { type Files, originOf } from "./test-support.js";
import type { TemplateManifest } from "./types.js";

const FILE_KINDS = "apps/api/file-kinds.ts";
const THEME = "apps/ui/src/theme.css";
const INDEX_CSS = "apps/ui/src/index.css";

const roots: string[] = [];

async function tree(files: Files): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "beztack-sync-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

function manifest(strategyByPath: TemplateManifest["strategyByPath"]): TemplateManifest {
  return {
    templateId: "beztack-core",
    currentVersion: "0.0.0",
    strategyByPath,
    appliedMigrations: [],
  };
}

async function sync(workspaceRoot: string, templateRoot: string, m: TemplateManifest) {
  const plan = await buildUpdatePlan({ workspaceRoot, templateRoot, manifest: m });
  const result = await applyUpdatePlan({ workspaceRoot, plan, dryRun: false });
  return { plan, result };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Custom-owned Template files", () => {
  it("creates file-kinds.ts on the first sync", async () => {
    const template = await tree({ [FILE_KINDS]: "template kinds\n" });
    const workspace = await tree({});

    const { result } = await sync(workspace, template, manifest({ "**": "mixed" }));

    expect(await readFile(join(workspace, FILE_KINDS), "utf-8")).toBe("template kinds\n");
    expect(result.conflicts).toEqual([]);
  });

  it("never overwrites the project's file-kinds.ts, even under a template-owned rule", async () => {
    const template = await tree({ [FILE_KINDS]: "template kinds v2\n" });
    const workspace = await tree({ [FILE_KINDS]: "my own kinds\n" });

    await sync(workspace, template, manifest({ "**": "template-owned" }));

    expect(await readFile(join(workspace, FILE_KINDS), "utf-8")).toBe("my own kinds\n");
  });

  it("never deletes the project's file-kinds.ts", async () => {
    const template = await tree({ "README.md": "x\n" });
    const workspace = await tree({ [FILE_KINDS]: "my own kinds\n", "README.md": "x\n" });

    await sync(workspace, template, manifest({ "**": "template-owned" }));

    expect(await readFile(join(workspace, FILE_KINDS), "utf-8")).toBe("my own kinds\n");
  });

  it("creates theme.css from the Template's copy in a project without one", async () => {
    const template = await tree({ [THEME]: ":root { --primary: navy; }\n" });
    const workspace = await tree({});

    const { result } = await sync(workspace, template, manifest({ "**": "template-owned" }));

    expect(await readFile(join(workspace, THEME), "utf-8")).toBe(":root { --primary: navy; }\n");
    expect(result.conflicts).toEqual([]);
  });

  it("keeps the project's theme.css when the Template changes its theme, and updates index.css", async () => {
    const template = await tree({
      [THEME]: ":root { --primary: celeste; }\n",
      [INDEX_CSS]: "/* template v2 */\n",
    });
    const workspace = await tree({
      [THEME]: ":root { --primary: #1d4ac2; }\n",
      [INDEX_CSS]: "/* template v1 */\n",
      ...originOf({ [INDEX_CSS]: "/* template v1 */\n" }),
    });

    await sync(workspace, template, manifest({ "**": "template-owned" }));

    expect(await readFile(join(workspace, THEME), "utf-8")).toBe(":root { --primary: #1d4ac2; }\n");
    expect(await readFile(join(workspace, INDEX_CSS), "utf-8")).toBe("/* template v2 */\n");
  });

  it("leaves a project's own Custom-owned paths for review, even when missing", async () => {
    const template = await tree({ "apps/api/src/product.ts": "template product\n" });
    const workspace = await tree({});

    const { result } = await sync(
      workspace,
      template,
      manifest({ "**": "mixed", "apps/api/src/**": "custom-owned" }),
    );

    await expect(readFile(join(workspace, "apps/api/src/product.ts"), "utf-8")).rejects.toThrow();
    expect(result.conflicts).toHaveLength(1);
  });
});
