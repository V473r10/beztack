import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export const REPOSITORY = resolve(import.meta.dirname, "../../..");

export async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

/** Copies the Template as it is in this repository, new files included, without what Git ignores. */
export function copyTemplate(root: string, paths: string[]): void {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...paths],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
    },
  );
  for (const path of listed.split("\0").filter(Boolean)) {
    if (existsSync(join(REPOSITORY, path))) {
      cpSync(join(REPOSITORY, path), join(root, path));
    }
  }
}

/** Commits everything in a folder, as a new repository or on top of what it has. */
export function commitAll(root: string, tag?: string): void {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "version");
  if (tag) {
    git("tag", tag);
  }
}
