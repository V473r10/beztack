import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createProject } from "../../create.js";
import { runResolve } from "../commands/resolve.js";
import {
  apply,
  type Files,
  oldOriginOf,
  ORIGIN,
  originOf,
  printed,
  read,
  readOriginRecord,
  tree,
  useTemplateSyncTrees,
  write,
} from "./test-support.js";

useTemplateSyncTrees();

const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const pkg = (value: unknown): Files => ({ "package.json": text(value) });
const readPkg = async (root: string) => JSON.parse(await read(root, "package.json"));

const T1 = { name: "beztack", version: "1.0.0", dependencies: { a: "1", b: "1", old: "1" } };
const T2 = { name: "beztack", version: "2.0.0", dependencies: { a: "2", b: "2", c: "1" } };

function resolve(decision: "accept" | "keep", workspaceRoot: string, templateRoot: string) {
  return runResolve({
    decision,
    workspaceRoot,
    paths: ["package.json"],
    templateRoot,
    refresh: false,
    dryRun: false,
  });
}

/** A project that knows the Template's package.json it was given. */
async function known(mine: unknown) {
  const workspace = await tree(pkg(T1));
  await apply(workspace, await tree(pkg(T1)));
  await write(workspace, pkg(mine));
  return workspace;
}

describe("package.json, knowing the version the project was given", () => {
  it("keeps the project's name and dependencies, and takes the Template's changes", async () => {
    const workspace = await known({
      name: "my-app",
      version: "0.3.0",
      dependencies: { a: "1", b: "1", mine: "9", old: "1" },
    });

    await apply(workspace, await tree(pkg(T2)));

    expect(await read(workspace, "package.json")).toBe(
      text({
        name: "my-app",
        version: "0.3.0",
        dependencies: { a: "2", b: "2", c: "1", mine: "9" },
      }),
    );
    expect(printed()).toContain("Conflicts: 0");
    expect(printed()).toContain("run `pnpm install`");
  });

  it("reports what both changed, keeping the project's, and still brings the rest", async () => {
    const workspace = await known({ ...T1, dependencies: { a: "7", b: "1" } });
    const template = await tree(pkg(T2));

    const { report } = await apply(workspace, template);
    await apply(workspace, template);

    expect((await readPkg(workspace)).dependencies).toEqual({ a: "7", b: "2", c: "1" });
    expect(report).toMatch(
      /- package\.json: .*\n {2}- dependencies\.a: yours "7", the Template's "2"\n/,
    );
    expect(printed()).toContain("Conflicts: 1");
  });

  it("accept takes the Template's side of the conflicts only, and keep settles them", async () => {
    const mine = { ...T1, name: "my-app", dependencies: { a: "7", b: "1", mine: "9" } };
    const template = await tree(pkg(T2));
    const [accepted, kept] = [await known(mine), await known(mine)];

    await resolve("accept", accepted, template);
    expect(await readPkg(accepted)).toEqual({
      name: "my-app",
      version: "2.0.0",
      dependencies: { a: "2", b: "2", c: "1", mine: "9" },
    });

    await apply(kept, template);
    await resolve("keep", kept, template);
    for (const root of [accepted, kept]) {
      await apply(root, template);
      expect(printed()).toContain("Conflicts: 0");
    }
    expect((await readPkg(kept)).dependencies.a).toBe("7");

    const T3 = { ...T2, dependencies: { ...T2.dependencies, b: "3" } };
    await apply(kept, await tree(pkg(T3)));
    expect((await readPkg(kept)).dependencies).toEqual({ a: "7", b: "3", c: "1", mine: "9" });
    expect(printed()).toContain("Conflicts: 0");
  });
});

describe("package.json with a record by 0.1.0, which only has hashes", () => {
  it("follows the Template when only `create` changed the file", async () => {
    const mine = { ...T1, name: "my-app" };
    const record = JSON.parse(String(oldOriginOf(pkg(mine))[ORIGIN]));
    record.files["package.json"].templateHash = "another";
    const workspace = await tree({ ...pkg(mine), [ORIGIN]: JSON.stringify(record) });

    await apply(workspace, await tree(pkg(T2)));

    expect(await readPkg(workspace)).toEqual({ ...T2, name: "my-app" });
    expect(printed()).toContain("Conflicts: 0");
  });

  it("reports what is missing and what differs when the project edited it, and adds neither", async () => {
    const mine = { ...T1, dependencies: { ...T1.dependencies, mine: "9" } };
    const workspace = await tree({ ...pkg(mine), ...oldOriginOf(pkg(T1)) });

    const template = await tree(pkg(T2));

    const { report } = await apply(workspace, template);

    expect((await readPkg(workspace)).dependencies).toEqual({
      a: "1",
      b: "1",
      mine: "9",
      old: "1",
    });
    expect(report).toContain('dependencies.c: yours has none, the Template\'s "1"');

    await resolve("accept", workspace, template);
    expect((await readPkg(workspace)).dependencies).toEqual({
      a: "2",
      b: "2",
      c: "1",
      mine: "9",
      old: "1",
    });
    expect(report).toContain('dependencies.b: yours "1", the Template\'s "2"');
  });
});

describe("keep on a package.json that apply has not merged", () => {
  const mine = { ...T1, dependencies: { ...T1.dependencies, a: "7" } };

  it("settles the values in conflict only: the next apply still brings the rest", async () => {
    const workspace = await known(mine);
    const template = await tree(pkg(T2));

    await resolve("keep", workspace, template);
    await apply(workspace, template);

    expect((await readPkg(workspace)).dependencies).toEqual({ a: "7", b: "2", c: "1" });
    expect(printed()).toContain("Conflicts: 0");
  });

  it("does the same once a custom-owned one is no longer custom-owned", async () => {
    const workspace = await known(mine);
    const template = await tree(pkg(T2));
    const policy = (strategy: string) => ({
      "beztack.template.json": JSON.stringify({ strategyByPath: { "**": strategy } }),
    });
    await write(workspace, policy("custom-owned"));

    await resolve("keep", workspace, template);
    await apply(workspace, template);
    expect(await readPkg(workspace)).toEqual(mine);
    expect(printed()).toContain("Conflicts: 0");

    await write(workspace, policy("mixed"));
    await apply(workspace, template);
    expect((await readPkg(workspace)).dependencies).toEqual({ a: "7", b: "2", c: "1" });
  });
});

describe("package.json in special cases", () => {
  it("keeps the indentation of the project's file", async () => {
    const workspace = await known(T1);
    const tabs = JSON.stringify({ ...T1, name: "my-app" }, null, "\t");
    await write(workspace, { "package.json": `${tabs}\n` });
    await apply(workspace, await tree(pkg(T2)));
    expect(await read(workspace, "package.json")).toBe(
      `${JSON.stringify({ ...T2, name: "my-app" }, null, "\t")}\n`,
    );
  });

  it("does not touch a custom-owned one, and still reports its conflicts", async () => {
    const mine = { ...T1, dependencies: { a: "7" } };
    const workspace = await tree({
      ...pkg(mine),
      ...originOf(pkg(T1)),
      "beztack.template.json": '{"strategyByPath":{"package.json":"custom-owned"}}',
    });
    const template = await tree(pkg({ ...T1, dependencies: { a: "8" } }));
    for (let time = 0; time < 2; time += 1) {
      await apply(workspace, template);
      expect(await readPkg(workspace)).toEqual(mine);
      expect(printed()).toContain("Conflicts: 1");
    }
  });

  it("takes the Template's copy whole when the project never changed it", async () => {
    const workspace = await tree({ ...pkg(T1), ...originOf(pkg(T1)) });
    const odd = '{ "name": "beztack", "odd": [1] }\n';
    await apply(workspace, await tree({ "package.json": odd }));
    expect(await read(workspace, "package.json")).toBe(odd);
  });

  it("keeps one that is not valid JSON as an ordinary conflict", async () => {
    const workspace = await tree({ "package.json": "{ broken", ...originOf(pkg(T1)) });
    await apply(workspace, await tree(pkg(T2)));
    expect(await read(workspace, "package.json")).toBe("{ broken");
    expect(printed()).toContain("Conflicts: 1");
  });

  it("is recorded by `create`, so the first update can tell who changed what", async () => {
    const template = await tree(pkg(T1));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: template });
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "template");
    const parent = await tree({});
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
    const workspace = join(parent, "my-app");
    expect((await readOriginRecord(workspace)).files["package.json"]?.base).toBe(text(T1));

    const mine = await readPkg(workspace);
    delete mine.dependencies.b;
    await write(workspace, pkg(mine));
    await apply(
      workspace,
      await tree(pkg({ ...T2, dependencies: { ...T1.dependencies, c: "1" } })),
    );

    expect(await readPkg(workspace)).toMatchObject({ name: "my-app", version: "2.0.0" });
    expect((await readPkg(workspace)).dependencies).toEqual({ a: "1", c: "1", old: "1" });
  });
});
