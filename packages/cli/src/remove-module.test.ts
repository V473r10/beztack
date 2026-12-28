import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { glob } from "glob";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { regenerateEntrypoints } from "./generate-entrypoints.js";
import { modules } from "./modules.js";
import { removeModule } from "./remove-module.js";
import { copyTemplate, REPOSITORY, writeFiles } from "./test-support.js";

const project = vi.hoisted(() => ({ root: "/nowhere" }));
vi.mock("./utils/workspace.js", () => ({ getWorkspaceRoot: () => project.root }));

const OPTIONAL = modules.filter((module) => !module.required).map((module) => module.name);

beforeEach(async () => {
  project.root = await mkdtemp(join(tmpdir(), "beztack-remove-module-"));
});
afterEach(() => rm(project.root, { recursive: true, force: true }));

const read = (path: string) => readFile(join(project.root, path), "utf8");
const write = (files: Record<string, string>) => writeFiles(project.root, files);
const copyApps = () => copyTemplate(project.root, ["apps/api", "apps/ui", "tsconfig.json"]);

async function codeOfProject(): Promise<string> {
  const files = await glob("{apps/**/*.{ts,tsx},apps/*/tsconfig*.json,tsconfig.json}", {
    cwd: project.root,
    ignore: ["apps/ui/src/routes.tsx", "apps/api/server/modules/index.ts", "**/*.test.*"],
  });
  return (await Promise.all(files.map(read))).join("\n");
}

/** Returns the errors. Uses the packages that are installed and built in this repository. */
async function typecheck(app: string, config: string): Promise<string> {
  const folder = join(project.root, "apps", app);
  await symlink(join(REPOSITORY, "apps", app, "node_modules"), join(folder, "node_modules"));
  // The projects it refers to are in the repository, already built.
  const path = join(folder, "tsconfig.check.json");
  await writeFile(path, JSON.stringify({ extends: `./${config}`, references: [] }));
  const tsc = join(REPOSITORY, "node_modules/typescript/bin/tsc");
  const args = [tsc, "-p", path, "--noEmit", "--composite", "false", "--incremental", "false"];
  return promisify(execFile)(process.execPath, args).then(
    ({ stdout }) => stdout,
    (error: { stdout?: string }) => error.stdout || String(error),
  );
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
    copyApps();
    const before = await codeOfProject();
    await removeModule(name);
    const after = await codeOfProject();
    for (const trace of traces) {
      expect(before).toContain(trace);
      expect(after).not.toContain(trace);
    }
  });

  it("leaves a project that typechecks without any of them, and keeps the rest", async () => {
    copyApps();
    for (const name of OPTIONAL) {
      await removeModule(name);
    }
    expect(await read("apps/ui/src/app.tsx")).toMatch(/<MembershipProvider>[\s\S]*<Home \/>/);
    expect(await read("apps/ui/src/main.tsx")).toContain(
      "<StrictMode>\n    <App />\n  </StrictMode>",
    );
    expect(await read("apps/ui/src/components/app-sidebar.tsx")).toContain('url: "/organizations"');
    expect(await read("apps/api/server/utils/auth.ts")).toContain('from "@/lib/email"');

    await regenerateEntrypoints();
    expect(
      await Promise.all([
        typecheck("api", "tsconfig.typecheck.json"),
        typecheck("ui", "tsconfig.app.json"),
      ]),
    ).toEqual(["", ""]);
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

  it.each([
    [
      "a guard, which would show what it protects",
      `import { RequirePaid } from "@/components/payments/require-paid";
export const Page = () => (
  <main>
    <RequirePaid>
      <p>secret</p>
    </RequirePaid>
  </main>
);
`,
    ],
    [
      "a route with other routes inside",
      `import Billing from "./app/billing/billing";
export const App = () => (
  <Routes>
    <Route element={<Billing />} path="billing">
      <Route element={<Mine />} path="mine" />
    </Route>
  </Routes>
);
`,
    ],
  ])("stops at %s", async (_case, code) => {
    await write({ "apps/ui/src/page.tsx": code });
    await expect(removeModule("payments")).rejects.toThrow(/page\.tsx:\d/);
    expect(await read("apps/ui/src/page.tsx")).toBe(code);
  });

  it("leaves a button that does more than go to a removed page", async () => {
    const button =
      '<div>\n    <Button onClick={() => { save(); navigate("/billing"); }}>Save</Button>\n  </div>';
    await write({
      "apps/ui/src/app.tsx": `import Billing from "./app/billing/billing";
export const App = () => (
  <Routes>
    <Route element={<Billing />} path="billing" />
  </Routes>
);
`,
      "apps/ui/src/mine.tsx": `export const Mine = () => (\n  ${button}\n);\n`,
    });
    await removeModule("payments");
    expect(await read("apps/ui/src/mine.tsx")).toContain("save();");
  });

  it("sees a dynamic import too", async () => {
    await write({ "apps/ui/src/use.ts": 'export const load = () => import("@beztack/ai");\n' });
    await expect(removeModule("ai")).rejects.toThrow(/use\.ts:1/);
  });
});

describe("the file that stands in for the email package", () => {
  const EMAIL = "apps/api/lib/email.ts";
  const AUTH = {
    "apps/api/server/auth.ts": 'import { sendEmail } from "@beztack/email";\nsendEmail();\n',
  };

  it("is written once, and then belongs to the project", async () => {
    await write(AUTH);
    await removeModule("email");
    expect(await read(EMAIL)).toContain("export function sendEmail");

    await write({ [EMAIL]: "export const sendEmail = mySender;\n" });
    await removeModule("email");
    expect(await read(EMAIL)).toBe("export const sendEmail = mySender;\n");
  });

  it.each([
    ["it lacks what the apps import", {}, "sendMany"],
    ["the project's own file there lacks it", { [EMAIL]: "export const mine = 1;\n" }, "sendEmail"],
  ])("stops when %s", async (_case, files: Record<string, string>, name) => {
    await write({
      ...files,
      "apps/api/server/a.ts": `import { ${name} } from "@beztack/email";\n${name}();\n`,
    });
    await expect(removeModule("email")).rejects.toThrow(new RegExp(`${name}.*lib/email\\.ts`));
    expect(await read("apps/api/server/a.ts")).toContain("@beztack/email");
  });

  it("is not brought back when nothing uses it", async () => {
    await write({ "apps/api/server/auth.ts": "export {};\n" });
    await removeModule("email");
    expect(existsSync(join(project.root, EMAIL))).toBe(false);
  });
});
