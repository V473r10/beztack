import { chmod, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { findPathBlocker, removeEmptyFolders, replaceFile } from "./disk.js";
import {
  describeTemplateFile,
  hashContent,
  type Origin,
  recordedProjectHash,
  writeOrigin,
} from "./origin.js";
import { describeKept } from "./planner.js";
import type { PlannedChange, UpdatePlan } from "./types.js";

interface ApplyInput {
  workspaceRoot: string;
  plan: UpdatePlan;
  dryRun: boolean;
}

export interface ApplyResult {
  applied: number;
  skipped: number;
  conflicts: string[];
}

/** Carries out the plan. Every decision, conflicts included, is already in it. */
export async function applyUpdatePlan(input: ApplyInput): Promise<ApplyResult> {
  const { workspaceRoot, plan } = input;
  const toApply = plan.changes.filter((change) => change.conflictReason === undefined);

  if (!input.dryRun) {
    const deletions = toApply.filter((change) => change.type === "delete");
    const writes = toApply.filter((change) => change.type !== "delete");

    for (const change of deletions) {
      await rm(join(workspaceRoot, change.path), { force: true });
    }
    for (const change of writes) {
      await writeChange(workspaceRoot, change);
    }
    // Not recorded: the rest of the file is still a conflict.
    for (const change of plan.conflicts) {
      if (change.partialContent !== undefined && change.partialContent !== change.currentContent) {
        await writeChange(workspaceRoot, { ...change, mergedContent: change.partialContent });
      }
    }

    // Without a readable record there is nothing to extend: leave it as it is.
    if (plan.nextOrigin) {
      const files = { ...plan.nextOrigin.files };
      for (const change of deletions) {
        delete files[change.path];
      }
      for (const change of writes) {
        // The Template's content on both sides: a file that kept a protected zone
        // of the project then counts as changed, and is never deleted as untouched.
        const template = describeTemplateFile(change.path, templateContentOf(change));
        const projectHash =
          change.type === "add"
            ? template.templateHash
            : recordedProjectHash(files[change.path], template.templateHash);
        files[change.path] = { projectHash, ...template };
      }
      await writeOrigin(workspaceRoot, { ...plan.nextOrigin, files });
    }
  }

  return {
    applied: toApply.length,
    skipped: plan.conflicts.length,
    conflicts: plan.conflicts.map((change) => `${change.path}: ${change.conflictReason}`),
  };
}

/**
 * Records that the project looked at the Template's version of these files and
 * kept its own, so they are not reported until the Template changes them again.
 */
export async function keepProjectVersions(
  workspaceRoot: string,
  origin: Origin,
  kept: PlannedChange[],
): Promise<void> {
  const files = { ...origin.files };
  for (const change of kept) {
    if (change.type === "delete") {
      // No longer the Template's in any way: from now on, a project-only file.
      delete files[change.path];
      continue;
    }
    const template = describeTemplateFile(change.path, templateContentOf(change));
    const projectHash = recordedProjectHash(files[change.path], template.templateHash);
    files[change.path] = { projectHash, ...template, ...describeKept(change) };
  }
  await writeOrigin(workspaceRoot, { ...origin, files });
}

/** Path and content hash of each file the plan adds, for the snapshot to undo. */
export function hashAddedFiles(plan: UpdatePlan): Record<string, string> {
  return Object.fromEntries(
    plan.changes
      .filter((change) => change.type === "add" && change.conflictReason === undefined)
      .map((change) => [change.path, hashContent(templateContentOf(change))]),
  );
}

async function writeChange(workspaceRoot: string, change: PlannedChange): Promise<void> {
  const destination = join(workspaceRoot, change.path);
  const blocker = await findPathBlocker(workspaceRoot, change.path);

  if (blocker?.kind === "folder") {
    await removeEmptyFolders(destination);
  } else if (blocker && !(blocker.kind === "file" && change.type === "modify")) {
    throw new Error(`Cannot write ${change.path}: ${blocker.path} is in the way`);
  }

  await replaceFile(destination, async (temporaryPath) => {
    await writeFile(temporaryPath, change.mergedContent ?? templateContentOf(change));
    if (change.type === "modify") {
      await chmod(temporaryPath, (await stat(destination)).mode);
    }
  });
}

function templateContentOf(change: PlannedChange): string | Buffer {
  return change.isBinary
    ? (change.templateBinaryContent ?? Buffer.alloc(0))
    : (change.templateContent ?? "");
}
