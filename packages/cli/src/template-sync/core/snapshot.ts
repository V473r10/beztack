import type { Dirent } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { findPathBlocker, removeEmptyFolders, replaceFile, replaceTextFile } from "./disk.js";
import { filterGitIgnoredFiles } from "./git-ignored.js";
import { hashContent, ORIGIN_FILE } from "./origin.js";

const SNAPSHOT_DIR = ".beztack/snapshots";
const SNAPSHOT_RECORD = ".beztack/snapshot.json";
/** Suffix of a snapshot still being copied. The folder loses it once complete. */
const PARTIAL_SUFFIX = ".partial";

interface SnapshotRecord {
  version: 1;
  /** Every file in the snapshot. */
  files: string[];
  /** Files the apply that took this snapshot was about to create, with the hash of each. */
  added: Record<string, string>;
}

export interface RollbackResult {
  /** Files created since the snapshot that rollback did not remove, with the reason if not obvious. */
  kept: string[];
  failed: { path: string; reason: string }[];
  /** Taken by 0.1.0, which recorded neither what it added nor whether it finished. */
  isOldSnapshot: boolean;
}

/**
 * Copies the project, except what Git ignores, since `apply` never touches it.
 * `added` lists what the apply is about to create: the only files a rollback removes.
 */
export async function createSnapshot(
  workspaceRoot: string,
  added: Record<string, string> = {},
): Promise<string> {
  const blocker = await findPathBlocker(workspaceRoot, SNAPSHOT_DIR);
  if (blocker && blocker.kind !== "folder") {
    const what = blocker.kind === "symlink" ? "a symbolic link" : "a file";
    throw new Error(
      `${blocker.path} is ${what}, not a folder, so no snapshot can be kept there. Nothing was changed.`,
    );
  }

  const id = await unusedSnapshotId(workspaceRoot);
  const files = await listProjectFiles(workspaceRoot);
  // `apply` updates the origin record, so a rollback must bring it back too.
  if ((await findPathBlocker(workspaceRoot, ORIGIN_FILE))?.kind === "file") {
    files.push(ORIGIN_FILE);
  }

  const snapshotRoot = join(workspaceRoot, SNAPSHOT_DIR, id);
  const partialRoot = `${snapshotRoot}${PARTIAL_SUFFIX}`;
  try {
    for (const path of files) {
      const destination = join(partialRoot, path);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(workspaceRoot, path), destination);
    }
    const record: SnapshotRecord = { version: 1, files, added };
    await replaceTextFile(join(partialRoot, SNAPSHOT_RECORD), `${JSON.stringify(record)}\n`);
    await rename(partialRoot, snapshotRoot);
  } catch (error) {
    await rm(partialRoot, { recursive: true, force: true });
    throw error;
  }

  return id;
}

/** The current time, with a number after it if another snapshot has that name. */
async function unusedSnapshotId(workspaceRoot: string): Promise<string> {
  const time = new Date().toISOString().replaceAll(":", "-");
  let id = time;
  for (let count = 2; ; count += 1) {
    const path = `${SNAPSHOT_DIR}/${id}`;
    const isTaken =
      (await findPathBlocker(workspaceRoot, path)) ??
      (await findPathBlocker(workspaceRoot, `${path}${PARTIAL_SUFFIX}`));
    if (!isTaken) {
      return id;
    }
    id = `${time}-${count}`;
  }
}

/**
 * Puts the snapshot's files back. Checks the snapshot before the first change,
 * and then goes on past a file it cannot restore, to leave as little undone as
 * possible. Removes only files the apply added and nobody changed since.
 */
export async function rollbackSnapshot(
  workspaceRoot: string,
  snapshotId: string,
): Promise<RollbackResult> {
  const { snapshotRoot, record, files } = await openSnapshot(workspaceRoot, snapshotId);
  const inSnapshot = new Set(files);
  const kept: string[] = [];
  const failed: RollbackResult["failed"] = [];
  const present = await listProjectFiles(workspaceRoot, (path, error) => {
    failed.push({ path, reason: messageOf(error) });
  });
  const created = present.filter((path) => !inSnapshot.has(path));

  for (const path of created) {
    try {
      const addedHash = record?.added[path];
      if (addedHash === hashContent(await readFile(join(workspaceRoot, path)))) {
        await rm(join(workspaceRoot, path));
      } else {
        kept.push(path);
      }
    } catch (error) {
      failed.push({ path, reason: `could not be removed: ${messageOf(error)}` });
    }
  }

  // Not among the project's files, but an apply creates it when there was none.
  if (
    record &&
    !inSnapshot.has(ORIGIN_FILE) &&
    (await findPathBlocker(workspaceRoot, ORIGIN_FILE))?.kind === "file"
  ) {
    await rm(join(workspaceRoot, ORIGIN_FILE)).catch((error: unknown) => {
      failed.push({ path: ORIGIN_FILE, reason: `could not be removed: ${messageOf(error)}` });
    });
  }

  const listed = new Set(present);
  for (const path of Object.keys(record?.added ?? {})) {
    const isHidden = !inSnapshot.has(path) && !listed.has(path);
    if (isHidden && (await findPathBlocker(workspaceRoot, path))?.kind === "file") {
      kept.push(`${path} (added by the update, but Git ignores it now)`);
    }
  }

  // 0.1.0 also copied files Git ignores, such as .env. Those are never touched.
  const toRestore = record ? files : await withoutGitIgnored(workspaceRoot, files);
  for (const path of toRestore) {
    try {
      await restoreFile(workspaceRoot, snapshotRoot, path);
    } catch (error) {
      failed.push({ path, reason: messageOf(error) });
    }
  }

  return { kept, failed, isOldSnapshot: record === null };
}

export async function clearSnapshots(workspaceRoot: string): Promise<void> {
  await rm(join(workspaceRoot, SNAPSHOT_DIR), {
    recursive: true,
    force: true,
  });
}

async function openSnapshot(workspaceRoot: string, id: string) {
  const isName = /^[^/\\]+$/.test(id) && id !== "." && id !== "..";
  const path = `${SNAPSHOT_DIR}/${id}`;
  if (!isName || (await findPathBlocker(workspaceRoot, path))?.kind !== "folder") {
    throw new Error(`Snapshot "${id}" not found. Nothing was changed.`);
  }
  const incomplete = new Error(`Snapshot ${id} is incomplete. Nothing was changed.`);
  if (id.endsWith(PARTIAL_SUFFIX)) {
    throw incomplete;
  }

  const snapshotRoot = join(workspaceRoot, path);
  const record = await readSnapshotRecord(snapshotRoot, incomplete);
  const present = await listFiles(snapshotRoot, { includeBeztackInternal: true });
  const files = present.filter((file) => file !== SNAPSHOT_RECORD);
  const onDisk = new Set(files);
  if (files.length === 0 || record?.files.some((file) => !onDisk.has(file))) {
    throw incomplete;
  }

  return { snapshotRoot, record, files };
}

/** Returns null for a snapshot without a record: 0.1.0 took it. */
async function readSnapshotRecord(
  snapshotRoot: string,
  incomplete: Error,
): Promise<SnapshotRecord | null> {
  let raw: string;
  try {
    raw = await readFile(join(snapshotRoot, SNAPSHOT_RECORD), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }

  try {
    const record = JSON.parse(raw) as SnapshotRecord;
    if (record.version === 1 && Array.isArray(record.files) && record.added) {
      return record;
    }
  } catch {
    // Reported below, as any other record that cannot be used.
  }
  throw incomplete;
}

async function restoreFile(
  workspaceRoot: string,
  snapshotRoot: string,
  path: string,
): Promise<void> {
  const source = join(snapshotRoot, path);
  const destination = join(workspaceRoot, path);
  const blocker = await findPathBlocker(workspaceRoot, path);

  if (blocker?.kind === "symlink") {
    throw new Error(`${blocker.path} is a symbolic link`);
  }
  if (blocker?.kind === "parent-file") {
    throw new Error(`${blocker.path} is a file, not a folder`);
  }
  if (blocker?.kind === "folder") {
    await removeEmptyFolders(destination).catch(() => {
      throw new Error("there is a folder with files in its place");
    });
  }
  if (blocker?.kind === "file" && (await readFile(source)).equals(await readFile(destination))) {
    return;
  }

  // A rename also replaces a read-only file, which writing into it would not.
  await replaceFile(destination, (temporaryPath) => copyFile(source, temporaryPath));
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Git cannot answer for a path beyond a symbolic link, so those stay in: restoring refuses them. */
async function withoutGitIgnored(workspaceRoot: string, paths: string[]): Promise<string[]> {
  const kept: string[] = [];
  const askable: string[] = [];
  for (const path of paths) {
    const isBeyondLink = (await findPathBlocker(workspaceRoot, path))?.kind === "symlink";
    (isBeyondLink ? kept : askable).push(path);
  }
  const absolute = askable.map((path) => join(workspaceRoot, path));
  for (const path of await filterGitIgnoredFiles(workspaceRoot, absolute)) {
    kept.push(relative(workspaceRoot, path).replaceAll("\\", "/"));
  }
  return kept;
}

async function listProjectFiles(
  workspaceRoot: string,
  onUnreadableFolder?: ListFilesOptions["onUnreadableFolder"],
): Promise<string[]> {
  const files = await listFiles(workspaceRoot, {
    includeBeztackInternal: false,
    onUnreadableFolder,
  });
  const absolute = files.map((path) => join(workspaceRoot, path));
  return (await filterGitIgnoredFiles(workspaceRoot, absolute)).map((path) =>
    relative(workspaceRoot, path).replaceAll("\\", "/"),
  );
}

interface ListFilesOptions {
  includeBeztackInternal: boolean;
  /** Called to go on past a folder that cannot be read. Without it, that is an error. */
  onUnreadableFolder?: (path: string, error: unknown) => void;
}

async function listFiles(root: string, options: ListFilesOptions): Promise<string[]> {
  const skipped = [".git", "node_modules", ".beztack-sandbox", ".nx", "dist"];
  if (!options.includeBeztackInternal) {
    skipped.push(".beztack");
  }
  const pending = [root];
  const files: string[] = [];

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) {
      continue;
    }

    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (!options.onUnreadableFolder) {
        throw error;
      }
      options.onUnreadableFolder(relative(root, current).replaceAll("\\", "/"), error);
      continue;
    }

    for (const entry of entries) {
      const path = relative(root, join(current, entry.name)).replaceAll("\\", "/");
      if (skipped.includes(path)) {
        continue;
      }
      if (entry.isDirectory()) {
        pending.push(join(current, entry.name));
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  }

  return files;
}
