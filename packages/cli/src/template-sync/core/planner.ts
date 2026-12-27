import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { computeDiff } from "./diff.js";
import { isProvenOrigin } from "./origin.js";
import { isMissingCustomOwnedTemplateFile, resolveOwnership } from "./ownership.js";
import type { FileChange, PlannedChange, TemplateManifest, UpdatePlan } from "./types.js";
import { mergeWithProtectedZones } from "./zone-merger.js";

interface BuildPlanInput {
  workspaceRoot: string;
  templateRoot: string;
  manifest: TemplateManifest;
}

/** Decides everything `apply` will do, so plan, inspect, the report and apply agree. */
export async function buildUpdatePlan(input: BuildPlanInput): Promise<UpdatePlan> {
  const diffResult = await computeDiff(input.workspaceRoot, input.templateRoot);
  const changes: PlannedChange[] = [];
  const projectOnlyFiles: string[] = [];

  for (const change of diffResult.changes) {
    const ownership = resolveOwnership(change.path, input.manifest.strategyByPath);

    // An update never deletes the project's own code: without a record that
    // the file came from the Template, it counts as the project's.
    if (change.projectOnly && ownership !== "custom-owned") {
      projectOnlyFiles.push(change.path);
      continue;
    }

    changes.push(planChange({ ...change, ownership }));
  }

  // Deletions run first, so they can clear the way for an added file.
  const deleted = new Set(
    changes
      .filter((change) => change.type === "delete" && change.conflictReason === undefined)
      .map((change) => change.path),
  );
  for (const change of changes) {
    change.conflictReason ??= await findBlockedReason(input.workspaceRoot, change, deleted);
  }

  return {
    changes,
    conflicts: changes.filter((change) => change.conflictReason !== undefined),
    projectOnlyFiles,
    skippedUnchangedTemplateFiles: diffResult.skippedUnchangedTemplateFiles,
    nextOrigin: diffResult.nextOrigin,
    originIsUnproven: diffResult.origin !== null && !isProvenOrigin(diffResult.origin),
  };
}

function planChange(change: PlannedChange): PlannedChange {
  // A Custom-owned Template file the project does not have yet is created
  // from the Template's copy; after that, the project's copy is never touched.
  if (change.ownership === "custom-owned" && !isMissingCustomOwnedTemplateFile(change)) {
    return { ...change, conflictReason: "custom-owned path must be reviewed manually" };
  }

  if (change.templateLink !== undefined) {
    return {
      ...change,
      conflictReason: `the Template now has a symbolic link at ${change.templateLink}, which an update never copies, so the file was kept`,
    };
  }

  if (change.type === "delete" && change.userModified) {
    return {
      ...change,
      conflictReason: "the Template removed this file, but the project changed it, so it was kept",
    };
  }

  if (change.type === "modify" && change.ownership === "mixed" && !change.isBinary) {
    const merged = mergeWithProtectedZones(
      change.currentContent ?? "",
      change.templateContent ?? "",
    );
    return {
      ...change,
      mergedContent: merged.content,
      conflictReason: merged.conflicts.length > 0 ? merged.conflicts.join(" ") : undefined,
    };
  }

  return change;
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
