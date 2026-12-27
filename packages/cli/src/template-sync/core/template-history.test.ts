import { execFileSync } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDefaultTemplateRoot, TEMPLATE_REPOSITORY } from "./post-checks.js";
import { readTemplateHistory } from "./template-history.js";
import { templateWithHistory, tree, useTemplateSyncTrees } from "./test-support.js";

useTemplateSyncTrees();

let stderr = "";
beforeEach(() => {
  stderr = "";
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});
afterEach(() => vi.unstubAllEnvs());

/** Makes Git read the Template's repository from this folder instead of the network. */
function serveTemplateFrom(folder: string): void {
  vi.stubEnv("GIT_CONFIG_COUNT", "1");
  vi.stubEnv("GIT_CONFIG_KEY_0", `url.${pathToFileURL(folder).href}.insteadOf`);
  vi.stubEnv("GIT_CONFIG_VALUE_0", TEMPLATE_REPOSITORY);
}

async function setup() {
  const template = await templateWithHistory({ "a.ts": "v1\n" }, { "a.ts": "v2\n" });
  execFileSync("git", ["branch", "-M", "main"], { cwd: template });
  serveTemplateFrom(template);
  const workspaceRoot = await tree({});
  const templateRoot = getDefaultTemplateRoot(workspaceRoot);
  await mkdir(templateRoot, { recursive: true });
  const cache = join(templateRoot, "..");
  const load = (offline = false) => readTemplateHistory({ workspaceRoot, templateRoot, offline });
  return { cache, load };
}

const V1 = Buffer.from("v1\n");

describe("the downloaded history of the Template", () => {
  it("is downloaded once, says so, and is then there offline", async () => {
    const { cache, load } = await setup();
    expect((await load())?.("a.ts", V1)).toBe(true);
    expect(stderr).toMatch(/Downloading the Template's history/);
    expect((await readdir(cache)).sort()).toEqual(["history.git", "main"]);

    stderr = "";
    const hasShipped = await load(true);
    expect(hasShipped?.("a.ts", V1)).toBe(true);
    expect(hasShipped?.("b.ts", V1)).toBe(false);
    expect(stderr).toBe("");
  });

  it("is downloaded again when a download that was cut left part of it", async () => {
    const { cache, load } = await setup();
    const partial = join(cache, "history.git");
    execFileSync("git", ["init", "-q", "--bare", partial]);
    await writeFile(join(partial, "objects", "pack", "tmp_pack_x"), "half");

    expect(await load(true)).toBeNull();
    expect((await load())?.("a.ts", V1)).toBe(true);
    expect((await load(true))?.("a.ts", V1)).toBe(true);
  });

  it("works for runs at the same time, also over a partial one", async () => {
    const { cache, load } = await setup();
    await mkdir(join(cache, "history.git"));

    const results = await Promise.all([load(), load(), load(), load()]);

    expect(results.map((hasShipped) => hasShipped?.("a.ts", V1))).toEqual([true, true, true, true]);
    expect((await load(true))?.("a.ts", V1)).toBe(true);
    expect((await readdir(cache)).sort()).toEqual(["history.git", "main"]);
  });

  it("says why it could not be downloaded, and leaves nothing behind", async () => {
    const { cache, load } = await setup();
    serveTemplateFrom("/nowhere/at/all");
    expect(await load()).toBeNull();
    expect(stderr).toMatch(/Could not download the Template's history: .*nowhere/s);
    expect(await readdir(cache)).toEqual(["main"]);
  });
});
