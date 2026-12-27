import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, vi } from "vitest";
import { runApply } from "../commands/apply.js";
import { hashContent, type Origin } from "./origin.js";

export type Files = Record<string, string | Buffer>;

export const ORIGIN = ".beztack/origin.json";

const roots: string[] = [];
let stdout = "";

/** Captures what commands print and removes the folders `tree` made. Call once per test file. */
export function useTemplateSyncTrees(): void {
  beforeEach(() => {
    stdout = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });
}

export function printed(): string {
  return stdout;
}

export async function write(root: string, files: Files): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

export async function tree(files: Files): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "beztack-sync-"));
  roots.push(root);
  await write(root, files);
  return root;
}

export function gitInit(root: string): void {
  execFileSync("git", ["init", "-q"], { cwd: root });
}

/** A Template with a history: each argument is one commit, the last one what it ships now. */
export async function templateWithHistory(...versions: Files[]): Promise<string> {
  const root = await tree({});
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  gitInit(root);
  for (const files of versions) {
    for (const entry of await readdir(root)) {
      if (entry !== ".git") {
        await rm(join(root, entry), { recursive: true });
      }
    }
    await write(root, files);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "version");
  }
  return root;
}

/** The origin record for files copied from the Template. */
export function originOf(files: Files): Files {
  return { [ORIGIN]: originJson(files, 2) };
}

/** The same record as 0.1.0 wrote it. */
export function oldOriginOf(files: Files): Files {
  return { [ORIGIN]: originJson(files) };
}

function originJson(files: Files, version?: number): string {
  const entries = Object.entries(files).map(([path, content]) => {
    const hash = hashContent(content);
    return [path, { projectHash: hash, templateHash: hash }];
  });
  return JSON.stringify({ version, createdAt: "2026-01-01", files: Object.fromEntries(entries) });
}

export async function readOriginRecord(root: string): Promise<Origin> {
  return JSON.parse(await readFile(join(root, ORIGIN), "utf-8"));
}

export function read(root: string, path: string): Promise<string> {
  return readFile(join(root, path), "utf-8");
}

/** Runs `template apply` and returns the snapshot it took and the report it wrote. */
export async function apply(workspaceRoot: string, templateRoot: string, dryRun = false) {
  stdout = "";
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
    snapshot: /Snapshot: (\S+)/.exec(stdout)?.[1] ?? "",
    report: await read(workspaceRoot, "beztack-sync-report.md"),
  };
}
