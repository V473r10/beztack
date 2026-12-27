import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Leaves out the paths the repository at `root` ignores. Without a repository, keeps them all. */
export async function filterGitIgnoredFiles(
  root: string,
  absolutePaths: string[],
): Promise<string[]> {
  if (absolutePaths.length === 0) {
    return absolutePaths;
  }

  if (!existsSync(join(root, ".git"))) {
    return absolutePaths;
  }

  const relativePaths = absolutePaths.map((absolutePath) =>
    normalizePath(relative(root, absolutePath)),
  );
  const ignored = await findGitIgnoredPaths(root, relativePaths);

  return absolutePaths.filter((absolutePath) => {
    const rel = normalizePath(relative(root, absolutePath));
    return !ignored.has(rel);
  });
}

async function findGitIgnoredPaths(root: string, relativePaths: string[]): Promise<Set<string>> {
  const ignored = new Set<string>();

  const chunkSize = 200;
  for (let index = 0; index < relativePaths.length; index += chunkSize) {
    const chunk = relativePaths.slice(index, index + chunkSize);
    try {
      const { stdout } = await execFileAsync("git", [
        "-C",
        root,
        "-c",
        "core.quotePath=false",
        "check-ignore",
        "--no-index",
        "--",
        ...chunk,
      ]);

      const lines = stdout
        .split("\n")
        .map((line) => normalizePath(line.trim()))
        .filter((line) => line.length > 0);

      for (const line of lines) {
        ignored.add(line);
      }
    } catch (error) {
      if (isNoIgnoredMatchError(error)) {
        continue;
      }

      return ignored;
    }
  }

  return ignored;
}

function isNoIgnoredMatchError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }

  return error.code === 1;
}

function normalizePath(path: string): string {
  return path.replaceAll("\\", "/");
}
