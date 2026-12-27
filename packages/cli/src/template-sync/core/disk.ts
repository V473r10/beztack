import { lstat, mkdir, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What already sits where a file should go: at the path itself, or in place of a parent folder. */
export interface PathBlocker {
  kind: "file" | "folder" | "symlink" | "parent-file";
  /** Relative to the root, with forward slashes. */
  path: string;
}

/**
 * Looks at a path without following symbolic links. Returns null when nothing
 * is there and every existing parent is a real folder.
 */
export async function findPathBlocker(
  root: string,
  relativePath: string,
): Promise<PathBlocker | null> {
  const segments = relativePath.split("/");

  for (let count = 1; count <= segments.length; count += 1) {
    const path = segments.slice(0, count).join("/");
    const stats = await lstatIfPresent(join(root, path));
    if (!stats) {
      return null;
    }
    if (stats.isSymbolicLink()) {
      return { kind: "symlink", path };
    }
    if (count === segments.length) {
      return { kind: stats.isDirectory() ? "folder" : "file", path };
    }
    if (!stats.isDirectory()) {
      return { kind: "parent-file", path };
    }
  }

  return null;
}

/** Replaces a file in one step, so a stopped process never leaves half of it. */
export async function replaceFile(
  destination: string,
  writeTo: (temporaryPath: string) => Promise<void>,
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  const temporaryPath = `${destination}.${process.pid}.beztack-tmp`;
  try {
    await writeTo(temporaryPath);
    await rename(temporaryPath, destination);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

export function replaceTextFile(destination: string, content: string): Promise<void> {
  return replaceFile(destination, (path) => writeFile(path, content, "utf-8"));
}

/** Removes a folder that holds nothing but folders. Fails if there is any file inside. */
export async function removeEmptyFolders(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await removeEmptyFolders(join(folder, entry.name));
    }
  }
  await rmdir(folder);
}

async function lstatIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}
