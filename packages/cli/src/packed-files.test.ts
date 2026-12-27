import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix, resolve } from "node:path";
import { Node, Project, type SourceFile, SyntaxKind } from "ts-morph";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Builds and packs the CLI as a release does, then uses only what is in the
 * tarball. Tests of `src/` cannot see a file that the build or `files` leaves out.
 */
const CLI = resolve(import.meta.dirname, "..");
const REPOSITORY = resolve(CLI, "../..");
const manifest = JSON.parse(readFileSync(join(CLI, "package.json"), "utf8"));

let work: string;
let packed: string;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "beztack-packed-"));
  const source = join(work, "source");
  mkdirSync(source);
  for (const name of ["package.json", "README.md"]) {
    cpSync(join(CLI, name), join(source, name));
  }
  const build = ["--no-dts", "--out-dir", join(source, "dist")];
  execFileSync(join(CLI, "node_modules/.bin/tsdown"), build, { cwd: CLI, stdio: "pipe" });
  execFileSync("pnpm", ["pack", "--pack-destination", work], { cwd: source, stdio: "pipe" });
  const tarball = readdirSync(work).find((name) => name.endsWith(".tgz")) ?? "";
  execFileSync("tar", ["-xzf", tarball], { cwd: work });
  packed = join(work, "package");
  symlinkSync(join(CLI, "node_modules"), join(packed, "node_modules"));
}, 60_000);

afterAll(() => rmSync(work, { recursive: true, force: true }));

function isDependency(name: string): boolean {
  return Object.keys(manifest.dependencies).some(
    (dependency) => name === dependency || name.startsWith(`${dependency}/`),
  );
}

/** Every module a file loads; `null` for one whose name is only known at run time. */
function loadedBy(file: SourceFile): Array<string | null> {
  const calls = file
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => call.getExpression().getKind() === SyntaxKind.ImportKeyword)
    .map((call) => {
      const [name] = call.getArguments();
      return Node.isStringLiteral(name) || Node.isNoSubstitutionTemplateLiteral(name)
        ? name.getLiteralValue()
        : null;
    });
  const declarations = [...file.getImportDeclarations(), ...file.getExportDeclarations()]
    .map((declaration) => declaration.getModuleSpecifierValue())
    .filter((name) => name !== undefined);
  return [...calls, ...declarations];
}

describe("the packed CLI", () => {
  it("has every file and dependency that its code loads", () => {
    const project = new Project({ compilerOptions: { allowJs: true } });
    const pending = [manifest.bin.beztack, manifest.main].map((path) => posix.normalize(path));
    const seen = new Set<string>();
    const missing: string[] = [];

    for (let path = pending.pop(); path; path = pending.pop()) {
      if (seen.has(path)) {
        continue;
      }
      seen.add(path);
      if (!existsSync(join(packed, path))) {
        missing.push(path);
        continue;
      }
      for (const name of loadedBy(project.addSourceFileAtPath(join(packed, path)))) {
        if (name?.startsWith(".")) {
          pending.push(posix.join(dirname(path), name));
        } else if (name === null) {
          missing.push(
            `${path}: an import() whose file the build cannot know, so it does not pack it`,
          );
        } else if (!isBuiltin(name) && !isDependency(name)) {
          missing.push(`${path}: ${name} is not in "dependencies"`);
        }
      }
    }

    expect(missing).toEqual([]);
    expect(seen.size).toBeGreaterThan(1);
  });

  it("leaves modules out of a project, and stops when it cannot", { timeout: 60_000 }, () => {
    const project = join(work, "project");
    const listed = execFileSync(
      "git",
      ["ls-files", "-z", "apps/api", "apps/ui", "packages/ai", "tsconfig.json", "package.json"],
      { cwd: REPOSITORY, encoding: "utf8" },
    );
    for (const path of listed.split("\0").filter(Boolean)) {
      if (existsSync(join(REPOSITORY, path))) {
        cpSync(join(REPOSITORY, path), join(project, path));
      }
    }
    // Installing is not what this checks.
    const bin = join(work, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "pnpm"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, "pnpm"), 0o755);
    const init = () =>
      spawnSync(
        process.execPath,
        [
          join(packed, manifest.bin.beztack),
          "init",
          "--modules",
          "payments,email,ocr,state",
          "--payment-provider",
          "polar",
        ],
        {
          cwd: project,
          encoding: "utf8",
          env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
        },
      );
    const app = join(project, "apps/ui/src/app.tsx");
    const original = readFileSync(app, "utf8");
    writeFileSync(app, `${original}\nexport const extra = AI;\n`);

    const stopped = init();
    expect(stopped.status).not.toBe(0);
    expect(stopped.stdout + stopped.stderr).toMatch(/Cannot leave out the ai module: .*app\.tsx/);
    expect(existsSync(join(project, "packages/ai"))).toBe(true);

    writeFileSync(app, original);
    const done = init();
    expect(done.stdout + done.stderr).not.toMatch(/warning|error/i);
    expect(done.status).toBe(0);
    expect(existsSync(join(project, "packages/ai"))).toBe(false);
    expect(readFileSync(app, "utf8")).not.toContain("app/ai/");
  });
});
