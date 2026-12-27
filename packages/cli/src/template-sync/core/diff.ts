import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { isTemplateExcludedPath } from "../../template-excludes.js";
import { isBinaryFileContent } from "../../utils/file-content.js";
import { findPathBlocker } from "./disk.js";
import { filterGitIgnoredFiles } from "./git-ignored.js";
import {
  describeTemplateFile,
  hashContent,
  isProvenOrigin,
  ORIGIN_VERSION,
  type Origin,
  readOrigin,
  recordedProjectHash,
} from "./origin.js";
import {
  type DetectedModule,
  detectModules,
  findExcludedModule,
  withoutExcludedDependencies,
} from "./left-out-modules.js";
import { isPackageJson } from "./package-json.js";
import { readTemplateHistory } from "./template-history.js";
import type { FileChange } from "./types.js";

const EXCLUDED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".nx",
  "dist",
  ".beztack",
  ".beztack-sandbox",
  "pnpm-lock.yaml",
  "beztack.template.json",
  "beztack-sync-report.md",
]);

interface DiffComputationResult {
  changes: FileChange[];
  skippedUnchangedTemplateFiles: number;
  isHistoryMissing: boolean;
  excludedModules: string[];
  detectedModules: DetectedModule[];
  excludedFileCounts: Record<string, number>;
  /** The project's origin record is by 0.1.0. */
  originIsUnproven: boolean;
  /**
   * The record `apply` starts from: only proven entries, with files in sync refreshed.
   * Null when the project has one that cannot be read, which is left as it is.
   */
  nextOrigin: Origin | null;
}

interface FileMapEntry {
  /** Hash of the bytes on disk, as `create` records `projectHash`. */
  rawHash: string;
  isBinary: boolean;
  textContent?: string;
  binaryContent?: Buffer;
}

interface DiffInput {
  workspaceRoot: string;
  templateRoot: string;
  /** From the manifest. Found out here when the project has no list yet. */
  excludedModules?: string[];
  offline?: boolean;
}

/** Compares every file of the project and the Template, sorted by path. */
export async function computeDiff(input: DiffInput): Promise<DiffComputationResult> {
  const { workspaceRoot, templateRoot } = input;
  const currentFiles = await loadFileMap(workspaceRoot);
  const templateFiles = await loadFileMap(templateRoot);
  const recorded = await readOrigin(workspaceRoot);
  const origin = recorded === "unreadable" ? null : recorded;
  const proven = origin !== null && isProvenOrigin(origin);
  const nextOrigin =
    recorded === "unreadable" ? null : startNextOrigin(origin ?? newOrigin(), templateFiles);

  const detectedModules = input.excludedModules
    ? []
    : detectModules({
        templatePaths: [...templateFiles.keys()],
        projectPaths: [...currentFiles.keys()],
        givenPaths: Object.entries(origin?.files ?? {})
          .filter(([, entry]) => entry.projectHash)
          .map(([path]) => path),
      });
  const excludedModules =
    input.excludedModules ??
    detectedModules.filter((module) => !module.isPresent).map((module) => module.name);
  const excludedFileCounts: Record<string, number> = {};
  removeExcludedDependencies(templateFiles, currentFiles, excludedModules);
  const allPaths = new Set([...currentFiles.keys(), ...templateFiles.keys()]);
  const changes: FileChange[] = [];
  let skippedUnchangedTemplateFiles = 0;

  for (const path of allPaths) {
    const currentFile = currentFiles.get(path);
    const templateFile = templateFiles.get(path);

    const record = origin?.files[path];

    if (currentFile === undefined && templateFile !== undefined) {
      const excludedModule = findExcludedModule(path, excludedModules);
      if (excludedModule !== undefined) {
        excludedFileCounts[excludedModule] = (excludedFileCounts[excludedModule] ?? 0) + 1;
        continue;
      }
      // The project removed or declined the file, and the Template's is still the same.
      if (record?.templateHash === hashEntryContent(templateFile)) {
        skippedUnchangedTemplateFiles += 1;
        continue;
      }
      const blocker = await findPathBlocker(workspaceRoot, path);
      if (blocker?.kind === "file" && (await hasSameContent(workspaceRoot, path, templateFile))) {
        continue;
      }
      changes.push({
        ...createAddChange(path, templateFile),
        blocker: blocker ?? undefined,
        record,
      });
      continue;
    }

    if (currentFile !== undefined && templateFile === undefined) {
      const inTemplate = await findPathBlocker(templateRoot, path);
      changes.push({
        ...createDeleteChange(path, currentFile),
        projectOnly: !(proven && record?.projectHash),
        currentHash: currentFile.rawHash,
        record,
        templateLink: inTemplate?.kind === "symlink" ? inTemplate.path : undefined,
      });
      continue;
    }

    if (currentFile === undefined || templateFile === undefined) {
      continue;
    }

    const currentHash = hashEntryContent(currentFile);
    const templateHash = hashEntryContent(templateFile);
    const hasChanged = currentHash !== templateHash;

    if (!hasChanged) {
      if (nextOrigin) {
        const projectHash = recordedProjectHash(nextOrigin.files[path], currentFile.rawHash);
        nextOrigin.files[path] = {
          projectHash,
          ...describeTemplateFile(path, toHashableContent(templateFile)),
        };
      }
      continue;
    }

    const isTemplateUnchanged = record?.templateHash === templateHash;
    const isComplete = record?.base === undefined || record.base === templateFile.textContent;
    if (isTemplateUnchanged && isComplete) {
      skippedUnchangedTemplateFiles += 1;
      continue;
    }

    changes.push({
      ...createModifyChange(path, currentFile, templateFile),
      currentHash,
      record,
      isTemplateUnchanged,
    });
  }

  const isHistoryMissing =
    origin !== null &&
    !proven &&
    !(await verifyOldRecord(input, changes, currentFiles, nextOrigin));

  return {
    changes: changes.sort((a, b) => a.path.localeCompare(b.path)),
    skippedUnchangedTemplateFiles,
    originIsUnproven: origin !== null && !proven,
    nextOrigin,
    isHistoryMissing,
    excludedModules,
    detectedModules,
    excludedFileCounts,
  };
}

/**
 * `create` 0.1.0 recorded the project's own files like the Template's. Before an
 * update replaces one that looks untouched, the Template's history must show it
 * shipped that very content. Returns false when that history is not there.
 */
async function verifyOldRecord(
  input: DiffInput,
  changes: FileChange[],
  currentFiles: Map<string, FileMapEntry>,
  nextOrigin: Origin | null,
): Promise<boolean> {
  const doubtful = changes.filter(
    ({ type, record, currentHash }) =>
      type === "modify" &&
      record?.templateHash === currentHash &&
      record?.projectHash === currentHash,
  );
  if (doubtful.length === 0) {
    return true;
  }

  const hasShipped = await readTemplateHistory({ ...input, offline: input.offline === true });
  for (const change of doubtful) {
    const file = currentFiles.get(change.path);
    if (file && !hasShipped?.(change.path, toBuffer(file))) {
      change.record = undefined;
      change.isUnverified = true;
      if (hasShipped && nextOrigin) {
        delete nextOrigin.files[change.path];
      }
    }
  }
  if (!hasShipped && nextOrigin) {
    // Still a record to verify, on an update that has the history.
    nextOrigin.version = undefined;
  }
  return hasShipped !== null;
}

function removeExcludedDependencies(
  templateFiles: Map<string, FileMapEntry>,
  currentFiles: Map<string, FileMapEntry>,
  excludedModules: string[],
): void {
  for (const [path, file] of templateFiles) {
    if (isPackageJson(path) && file.textContent !== undefined) {
      const content = withoutExcludedDependencies(
        path,
        file.textContent,
        excludedModules,
        currentFiles.get(path)?.textContent,
      );
      templateFiles.set(path, { ...file, textContent: content, rawHash: hashContent(content) });
    }
  }
}

function newOrigin(): Origin {
  return { version: ORIGIN_VERSION, createdAt: new Date().toISOString(), files: {} };
}

/**
 * `create` 0.1.0 also listed files that never came from the Template. Its
 * entries are trusted only for paths the Template ships now.
 */
function startNextOrigin(origin: Origin, templateFiles: Map<string, FileMapEntry>): Origin {
  const files = Object.entries(origin.files).filter(
    ([path]) => isProvenOrigin(origin) || templateFiles.has(path),
  );
  return { ...origin, version: ORIGIN_VERSION, files: Object.fromEntries(files) };
}

/** For a file on disk that the project's file list left out because Git ignores it. */
async function hasSameContent(
  workspaceRoot: string,
  path: string,
  templateFile: FileMapEntry,
): Promise<boolean> {
  return hashContent(await readFile(join(workspaceRoot, path))) === templateFile.rawHash;
}

async function loadFileMap(root: string): Promise<Map<string, FileMapEntry>> {
  const entries = await listFiles(root);
  const map = new Map<string, FileMapEntry>();

  for (const absolutePath of entries) {
    const rel = normalizePath(relative(root, absolutePath));
    const content = await readFile(absolutePath);
    const isBinary = isBinaryFileContent(rel, content);
    if (isBinary) {
      map.set(rel, {
        rawHash: hashContent(content),
        isBinary: true,
        binaryContent: content,
      });
      continue;
    }

    map.set(rel, {
      rawHash: hashContent(content),
      isBinary: false,
      textContent: content.toString("utf-8"),
    });
  }

  return map;
}

function createAddChange(path: string, file: FileMapEntry): FileChange {
  if (file.isBinary) {
    return {
      path,
      type: "add",
      isBinary: true,
      templateBinaryContent: file.binaryContent,
    };
  }

  return {
    path,
    type: "add",
    isBinary: false,
    templateContent: file.textContent,
  };
}

function createDeleteChange(path: string, file: FileMapEntry): FileChange {
  if (file.isBinary) {
    return {
      path,
      type: "delete",
      isBinary: true,
      currentBinaryContent: file.binaryContent,
    };
  }

  return {
    path,
    type: "delete",
    isBinary: false,
    currentContent: file.textContent,
  };
}

function createModifyChange(
  path: string,
  currentFile: FileMapEntry,
  templateFile: FileMapEntry,
): FileChange {
  const isBinary = currentFile.isBinary || templateFile.isBinary;
  if (isBinary) {
    return {
      path,
      type: "modify",
      isBinary: true,
      currentBinaryContent: toBuffer(currentFile),
      templateBinaryContent: toBuffer(templateFile),
    };
  }

  return {
    path,
    type: "modify",
    isBinary: false,
    currentContent: currentFile.textContent,
    templateContent: templateFile.textContent,
  };
}

function hashEntryContent(entry: FileMapEntry): string {
  return hashContent(toHashableContent(entry));
}

function toHashableContent(entry: FileMapEntry): string | Buffer {
  if (entry.isBinary) {
    return entry.binaryContent ?? Buffer.alloc(0);
  }
  return entry.textContent ?? "";
}

function toBuffer(entry: FileMapEntry): Buffer {
  if (entry.isBinary) {
    return entry.binaryContent ?? Buffer.alloc(0);
  }

  return Buffer.from(entry.textContent ?? "", "utf-8");
}

async function listFiles(root: string): Promise<string[]> {
  const collected: string[] = [];
  const pending: string[] = [root];

  while (pending.length > 0) {
    const currentDir = pending.pop();
    if (!currentDir) {
      continue;
    }

    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const absolutePath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        const rel = normalizePath(relative(root, absolutePath));
        if (shouldExclude(rel)) {
          continue;
        }
        pending.push(absolutePath);
        continue;
      }

      if (entry.isFile()) {
        const rel = normalizePath(relative(root, absolutePath));
        if (shouldExclude(rel)) {
          continue;
        }
        collected.push(absolutePath);
      }
    }
  }

  return filterGitIgnoredFiles(root, collected);
}

function shouldExclude(relativePath: string): boolean {
  if (relativePath.length === 0) {
    return false;
  }

  if (isTemplateExcludedPath(relativePath)) {
    return true;
  }

  const pathSegments = relativePath.split("/");

  for (const segment of pathSegments) {
    if (EXCLUDED_SEGMENTS.has(segment)) {
      return true;
    }
  }

  return false;
}

function normalizePath(path: string): string {
  return path.replaceAll("\\", "/");
}
