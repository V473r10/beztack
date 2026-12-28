import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CreateProjectOptions, createProject } from "./create.js";
import { initProject } from "./init-project.js";
import { runApply } from "./template-sync/commands/apply.js";
import { TEMPLATE_REPOSITORY } from "./template-sync/core/post-checks.js";
import { commitAll, REPOSITORY, writeFiles } from "./test-support.js";

vi.mock("./init-project.js", () => ({ initProject: vi.fn() }));

const NX = '{\n  "nxCloudId": "beztack\'s",\n  "plugins": []\n}\n';
const FILES = {
  "package.json": '{\n  "name": "@beztack/source"\n}\n',
  "nx.json": NX,
  "a.txt": "tagged\n",
};

let work: string;
let template: string;
let printed: string;

beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), "beztack-create-"));
  template = join(work, "template");
  await writeFiles(template, FILES);
  commitAll(template);
  vi.spyOn(process, "cwd").mockReturnValue(work);
  vi.spyOn(process, "chdir").mockImplementation(() => undefined);
  printed = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(work, { recursive: true, force: true });
});

const create = (options: CreateProjectOptions = {}) =>
  createProject({
    nonInteractive: true,
    name: "shop",
    defaultCurrency: "USD",
    defaultLocale: "en-US",
    initializeGit: false,
    installDependencies: false,
    initializeModules: false,
    ...options,
  });
const read = (path: string) => readFile(join(work, "shop", path), "utf8");

describe("the folder", () => {
  it("is refused when it has files, before anything is touched", async () => {
    const mine = { "a.txt": "mine\n", "apps/ui/src/app/ai/notes.md": "mine\n" };
    await writeFiles(join(work, "shop"), mine);

    await expect(create({ templateSource: template })).rejects.toThrow(/shop.*not empty/);

    expect((await readdir(join(work, "shop"))).sort()).toEqual(["a.txt", "apps"]);
    expect(await read("a.txt")).toBe("mine\n");
    expect(await read("apps/ui/src/app/ai/notes.md")).toBe("mine\n");
  });

  it("is refused when it is a file", async () => {
    await writeFiles(work, { shop: "mine\n" });
    await expect(create({ templateSource: template })).rejects.toThrow(/shop/);
    expect(await readFile(join(work, "shop"), "utf8")).toBe("mine\n");
  });

  it("can exist when it is empty", async () => {
    await mkdir(join(work, "shop"));
    await create({ templateSource: template });
    expect(await read("a.txt")).toBe("tagged\n");
  });

  it("is named, with what to do, when create stops midway", async () => {
    vi.mocked(initProject).mockRejectedValueOnce(new Error("Cannot leave out the ai module"));
    await expect(create({ templateSource: template, initializeModules: true })).rejects.toThrow(
      /Cannot leave out the ai module[\s\S]*shop[\s\S]*not finished[\s\S]*[Dd]elete it/,
    );
  });

  it("is not made when payments has no provider", async () => {
    await expect(
      create({ templateSource: template, initializeModules: true, selectedModules: ["payments"] }),
    ).rejects.toThrow(/--payment-provider/);
    expect(existsSync(join(work, "shop"))).toBe(false);
  });
});

describe("the Template's version", () => {
  /** Makes Git read the Template's repository from the local one instead of the network. */
  function serveTemplate() {
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", `url.${pathToFileURL(template).href}.insteadOf`);
    vi.stubEnv("GIT_CONFIG_VALUE_0", TEMPLATE_REPOSITORY);
  }
  async function releaseAndMoveOn() {
    const manifest = await readFile(join(REPOSITORY, "packages/cli/package.json"), "utf8");
    await writeFiles(template, { released: "yes\n" });
    commitAll(template, `v${JSON.parse(manifest).version}`);
    await writeFiles(template, { "a.txt": "main\n" });
    commitAll(template);
  }

  it("is the tag of this CLI's version", async () => {
    serveTemplate();
    await releaseAndMoveOn();
    await create();
    expect(await read("a.txt")).toBe("tagged\n");
  });

  it("can be another tag or branch", async () => {
    serveTemplate();
    await releaseAndMoveOn();
    await create({ templateRef: "main" });
    expect(await read("a.txt")).toBe("main\n");
  });

  it("stops with a clear error, and makes no folder, when the tag is missing", async () => {
    serveTemplate();
    await expect(create()).rejects.toThrow(/no tag or branch "v\d.*--template-ref/s);
    expect(existsSync(join(work, "shop"))).toBe(false);
  });
});

describe("the created project", () => {
  it("does not send its runs to Beztack's Nx Cloud, nor after an update", async () => {
    await create({ templateSource: template });
    expect(await read("nx.json")).toBe('{\n  "plugins": []\n}\n');

    await writeFiles(template, { "nx.json": NX.replace("[]", '["new"]') });
    await runApply({
      workspaceRoot: join(work, "shop"),
      parsed: { positional: ["apply"], flags: { "template-root": template } },
      refresh: false,
      offline: false,
    });
    expect(await read("nx.json")).toBe('{\n  "plugins": ["new"]\n}\n');
  });

  it("has its name and description where the formatter wants them", async () => {
    await writeFiles(template, { "package.json": '{"name":"b","version":"1.0.0","private":true}' });
    commitAll(template);
    await create({ templateSource: template, description: "My shop" });
    expect(Object.keys(JSON.parse(await read("package.json")))).toEqual([
      "name",
      "version",
      "description",
      "private",
    ]);
  });

  it("is given next steps that are scripts of the Template", async () => {
    await create({ templateSource: template });
    const { scripts } = JSON.parse(await readFile(join(REPOSITORY, "package.json"), "utf8"));
    const steps = printed.slice(printed.indexOf("Next steps")).split("\n");
    const commands = steps.map((line) => line.trim()).filter((line) => line.startsWith("pnpm "));
    expect(commands).toEqual(["pnpm install", "pnpm db:migrate", "pnpm dev"]);
    expect(Object.keys(scripts)).toEqual(expect.arrayContaining(["db:migrate", "dev"]));
  });
});
