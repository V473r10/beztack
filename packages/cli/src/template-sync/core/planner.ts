import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { computeDiff } from "./diff.js";
import { describeTemplateFile, hashContent, type Origin, recordedProjectHash } from "./origin.js";
import { findPolicyRule, isMissingCustomOwnedTemplateFile, resolveOwnership } from "./ownership.js";
import {
  baseAfterKeeping,
  isPackageJson,
  mergePackageJson,
  type PackageJsonMerge,
  withoutCreatedFields,
} from "./package-json.js";
import type { FileChange, PlannedChange, TemplateManifest, UpdatePlan } from "./types.js";
import { mergeWithProtectedZones } from "./zone-merger.js";

interface BuildPlanInput {
  workspaceRoot: string;
  templateRoot: string;
  manifest: TemplateManifest;
  offline?: boolean;
}

/** Decides everything `apply` will do, so plan, inspect, the report and apply agree. */
export async function buildUpdatePlan(input: BuildPlanInput): Promise<UpdatePlan> {
  const diffResult = await computeDiff({
    ...input,
    excludedModules: input.manifest.excludedModules,
  });
  let { skippedUnchangedTemplateFiles } = diffResult;
  const changes: PlannedChange[] = [];
  const projectOnlyFiles: string[] = [];

  for (const change of diffResult.changes) {
    // An update never deletes the project's own code: without a record that
    // the file came from the Template, it counts as the project's.
    if (change.projectOnly) {
      projectOnlyFiles.push(change.path);
      continue;
    }

    const packageJson = mergeProjectPackageJson(change, "mine");
    if (packageJson?.conflicts.length === 0 && packageJson.content === change.currentContent) {
      // Everything the Template changed is in the project's copy already.
      settle(diffResult.nextOrigin, change);
      continue;
    }
    const planned = planChange(change, input.manifest, packageJson);
    if (change.isTemplateUnchanged && (planned.ownership === "custom-owned" || !packageJson)) {
      skippedUnchangedTemplateFiles += 1;
      continue;
    }
    changes.push(planned);
  }

  await addBlockedReasons(input.workspaceRoot, changes);

  return {
    changes,
    conflicts: changes.filter((change) => change.conflictReason !== undefined),
    projectOnlyFiles,
    skippedUnchangedTemplateFiles,
    nextOrigin: diffResult.nextOrigin,
    originIsUnproven: diffResult.originIsUnproven,
    isHistoryMissing: diffResult.isHistoryMissing,
    excludedModules: diffResult.excludedModules,
    detectedModules: diffResult.detectedModules,
    excludedFileCounts: diffResult.excludedFileCounts,
  };
}

/**
 * The same plan, reduced to these conflicts and with the Template's version
 * chosen for each. What still has a reason cannot be written safely.
 */
export async function acceptConflicts(
  workspaceRoot: string,
  plan: UpdatePlan,
  accepted: PlannedChange[],
): Promise<UpdatePlan> {
  const changes = accepted.map((change) => ({
    ...change,
    mergedContent: mergeProjectPackageJson(change, "template")?.content ?? change.mergedContent,
    conflictReason: findTemplateLinkReason(change),
  }));
  await addBlockedReasons(workspaceRoot, changes);
  return {
    ...plan,
    changes,
    conflicts: changes.filter((change) => change.conflictReason !== undefined),
  };
}

function planChange(
  change: FileChange,
  manifest: TemplateManifest,
  packageJson: PackageJsonMerge | null,
): PlannedChange {
  const ownership = resolveOwnership(change.path, manifest.strategyByPath);
  const conflictReason = packageJson
    ? describeValueConflicts(packageJson)
    : findConflictReason(change, ownership === "mixed");
  const planned: PlannedChange = { ...change, ownership, conflictReason };

  if (packageJson) {
    planned.mergedContent = packageJson.content;
    planned.partialContent =
      conflictReason && ownership !== "custom-owned" ? packageJson.content : undefined;
  } else if (change.type === "modify" && ownership === "mixed" && !change.isBinary) {
    planned.mergedContent = mergeZones(change).content;
  }

  // A Custom-owned Template file the project does not have yet is created
  // from the Template's copy; after that, the project's copy is never touched.
  if (ownership === "custom-owned" && !isMissingCustomOwnedTemplateFile(change)) {
    return {
      ...planned,
      conflictReason: "custom-owned path must be reviewed manually",
      heldBackBy: conflictReason ? undefined : findPolicyRule(change.path, manifest.strategyByPath),
    };
  }

  return planned;
}

/** Null for any other file, and for one that is not valid JSON: those are compared whole. */
function mergeProjectPackageJson(
  change: FileChange,
  prefer: "mine" | "template",
): PackageJsonMerge | null {
  const { record, currentContent: mine, templateContent: template } = change;
  if (
    change.type !== "modify" ||
    !isPackageJson(change.path) ||
    mine === undefined ||
    template === undefined
  ) {
    return null;
  }
  if (record?.templateHash === change.currentHash) {
    return { content: template, conflicts: [] };
  }

  return mergePackageJson({ base: findPackageJsonBase(change), mine, template, prefer });
}

function findPackageJsonBase({ record, currentHash, currentContent = "" }: FileChange) {
  if (record?.base !== undefined || !record) {
    return record?.base;
  }
  if (record.templateHash === currentHash) {
    return currentContent;
  }
  return record.projectHash === currentHash ? withoutCreatedFields(currentContent) : undefined;
}

/** What to record for files in conflict that the project keeps as they are. */
export function describeKept(change: PlannedChange): { base?: string } {
  const { currentContent: mine, templateContent: template } = change;
  return isPackageJson(change.path) && mine !== undefined && template !== undefined
    ? { base: baseAfterKeeping({ base: findPackageJsonBase(change), mine, template }) }
    : {};
}

function describeValueConflicts({ conflicts }: PackageJsonMerge): string | undefined {
  return conflicts.length > 0
    ? `yours was kept where both sides differ:${conflicts.map((line) => `\n  - ${line}`).join("")}`
    : undefined;
}

function settle(nextOrigin: Origin | null, { path, templateContent = "" }: FileChange): void {
  if (nextOrigin) {
    const template = describeTemplateFile(path, templateContent);
    const projectHash = recordedProjectHash(nextOrigin.files[path], template.templateHash);
    nextOrigin.files[path] = { projectHash, ...template };
  }
}

/** Why the two sides cannot be combined, whoever owns the path. */
function findConflictReason(change: FileChange, keepsZones: boolean): string | undefined {
  const { record } = change;

  switch (change.type) {
    case "add":
      return record && "the project removed this file, and the Template changed it since";
    case "delete":
      return (
        findTemplateLinkReason(change) ??
        (record?.projectHash === change.currentHash
          ? undefined
          : "the Template removed this file, but the project changed it, so it was kept")
      );
    case "modify": {
      const zones = keepsZones && !change.isBinary ? mergeZones(change).conflicts : [];
      if (zones.length > 0) {
        return zones.join(" ");
      }
      if (change.isUnverified) {
        return "the record by 0.1.0 does not prove that it came from the Template, whose file differs";
      }
      if (!record) {
        return "it differs from the Template's, and there is no record of which side changed it";
      }
      return record.templateHash === change.currentHash ||
        (keepsZones && changedOnlyZones(change, record.templateHash))
        ? undefined
        : "both the project and the Template changed this file";
    }
  }
}

function mergeZones(change: FileChange) {
  return mergeWithProtectedZones(change.currentContent ?? "", change.templateContent ?? "");
}

/** With the Template's own zones put back, the project's copy is the one it was given. */
function changedOnlyZones(change: FileChange, recordedHash: string): boolean {
  if (change.isBinary) {
    return false;
  }
  const restored = mergeWithProtectedZones(
    change.templateContent ?? "",
    change.currentContent ?? "",
  );
  return restored.conflicts.length === 0 && hashContent(restored.content) === recordedHash;
}

function findTemplateLinkReason({ templateLink }: FileChange): string | undefined {
  return templateLink === undefined
    ? undefined
    : `the Template now has a symbolic link at ${templateLink}, which an update never copies, so the file was kept`;
}

async function addBlockedReasons(workspaceRoot: string, changes: PlannedChange[]): Promise<void> {
  // Deletions run first, so they can clear the way for an added file.
  const deleted = new Set(
    changes
      .filter((change) => change.type === "delete" && change.conflictReason === undefined)
      .map((change) => change.path),
  );
  for (const change of changes) {
    change.conflictReason ??= await findBlockedReason(workspaceRoot, change, deleted);
  }
}

async function findBlockedReason(
  workspaceRoot: string,
  { blocker, path }: FileChange,
  deleted: Set<string>,
): Promise<string | undefined> {
  switch (blocker?.kind) {
    case "symlink":
      return `${blocker.path} is a symbolic link, and an update never writes through one`;
    case "file":
      return "Git ignores the project's copy, which differs from the Template's, so it was kept";
    case "parent-file":
      return deleted.has(blocker.path)
        ? undefined
        : `the Template needs a folder at ${blocker.path}, where the project has a file`;
    case "folder":
      return (await holdsOtherFiles(workspaceRoot, path, deleted))
        ? "the Template has a file here, but the project has a folder with its own files"
        : undefined;
    default:
      return undefined;
  }
}

async function holdsOtherFiles(
  workspaceRoot: string,
  folder: string,
  deleted: Set<string>,
): Promise<boolean> {
  for (const entry of await readdir(join(workspaceRoot, folder), { withFileTypes: true })) {
    const path = `${folder}/${entry.name}`;
    const isOther = entry.isDirectory()
      ? await holdsOtherFiles(workspaceRoot, path, deleted)
      : !deleted.has(path);
    if (isOther) {
      return true;
    }
  }
  return false;
}
