import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { glob } from "glob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modules } from "./modules.js";
import { removeModule } from "./remove-module.js";

const project = vi.hoisted(() => ({ root: "/nowhere" }));
vi.mock("./utils/workspace.js", () => ({ getWorkspaceRoot: () => project.root }));

const REPOSITORY = resolve(import.meta.dirname, "../../..");
const OPTIONAL = modules.filter((module) => !module.required).map((module) => module.name);

beforeEach(async () => {
  project.root = await mkdtemp(join(tmpdir(), "beztack-remove-module-"));
});
afterEach(() => rm(project.root, { recursive: true, force: true }));

const read = (path: string) => readFile(join(project.root, path), "utf8");
async function write(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(project.root, path)), { recursive: true });
    await writeFile(join(project.root, path), content);
  }
}

/** The Template as it is in this repository, so a change there that the removal cannot follow fails here. */
async function copyTemplate() {
  const listed = execFileSync("git", ["ls-files", "-z", "apps/api", "apps/ui", "tsconfig.json"], {
    cwd: REPOSITORY,
    encoding: "utf8",
  });
  for (const path of listed.split("\0").filter(Boolean)) {
    if (/\.(tsx?|json)$/.test(path) && existsSync(join(REPOSITORY, path))) {
      await cp(join(REPOSITORY, path), join(project.root, path));
    }
  }
}

async function codeOfProject(): Promise<string> {
  const files = await glob("{apps/**/*.{ts,tsx},apps/*/tsconfig*.json,tsconfig.json}", {
    cwd: project.root,
    ignore: ["apps/ui/src/routes.tsx", "apps/api/server/modules/index.ts", "**/*.test.*"],
  });
  return (await Promise.all(files.map(read))).join("\n");
}

// Parses every file of both apps, once per module.
describe("removing a module from the Template", { timeout: 60_000 }, () => {
  it.each([
    ["ai", ["packages/ai", "app/ai/", '"/ai"', "<AI />"]],
    ["ocr", ["@beztack/ocr", "packages/ocr", "app/ocr/", '"/ocr"', "<OCR />"]],
    ["state", ["@beztack/state", "packages/state", "NuqsAdapter", "NuqsDemo"]],
    ["email", ['"@beztack/email"']],
    ["payments", ["app/billing/", "components/payments/", "<Pricing />", 'url: "/billing"']],
  ])("%s leaves nothing that uses it", async (name, traces) => {
    await copyTemplate();
    const before = await codeOfProject();
    await removeModule(name);
    const after = await codeOfProject();
    for (const trace of traces) {
      expect(before).toContain(trace);
      expect(after).not.toContain(trace);
    }
  });

  it("works for all of them together, and keeps the rest of the app", async () => {
    await copyTemplate();
    for (const name of OPTIONAL) {
      await removeModule(name);
    }
    expect(await read("apps/ui/src/app.tsx")).toMatch(/<MembershipProvider>[\s\S]*<Home \/>/);
    expect(await read("apps/ui/src/main.tsx")).toContain(
      "<StrictMode>\n    <App />\n  </StrictMode>",
    );
    expect(await read("apps/ui/src/components/app-sidebar.tsx")).toContain('url: "/organizations"');
    expect(await read("apps/api/server/utils/auth.ts")).toContain('from "@/lib/email"');
  });
});

describe("code that cannot be removed", () => {
  it("stops, names the place, and changes nothing", async () => {
    const files = {
      "apps/ui/src/app/ai/ai.tsx": "export const AI = () => null;\n",
      "apps/ui/src/use.ts": 'import { AI } from "./app/ai/ai";\n\nexport const mine = AI();\n',
      "packages/ai/package.json": "{}\n",
    };
    await write(files);

    await expect(removeModule("ai")).rejects.toThrow(/ai.*apps\/ui\/src\/use\.ts:\d.*AI/s);

    for (const [path, content] of Object.entries(files)) {
      expect(await read(path)).toBe(content);
    }
  });

  it("sees a dynamic import too", async () => {
    await write({ "apps/ui/src/use.ts": 'export const load = () => import("@beztack/ai");\n' });
    await expect(removeModule("ai")).rejects.toThrow(/use\.ts:1/);
  });
});
