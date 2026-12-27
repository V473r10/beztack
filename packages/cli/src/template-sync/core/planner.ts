import { computeDiff } from "./diff.js";
import { isMissingCustomOwnedTemplateFile, resolveOwnership } from "./ownership.js";
import type { PlannedChange, TemplateManifest, UpdatePlan } from "./types.js";

interface BuildPlanInput {
  workspaceRoot: string;
  templateRoot: string;
  manifest: TemplateManifest;
}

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

    let conflictReason: string | undefined;
    // A Custom-owned Template file the project does not have yet is created
    // from the Template's copy; after that, the project's copy is never touched.
    if (ownership === "custom-owned" && !isMissingCustomOwnedTemplateFile(change)) {
      conflictReason = "custom-owned path must be reviewed manually";
    } else if (change.type === "delete" && change.userModified) {
      conflictReason = "the Template removed this file, but the project changed it, so it was kept";
    }

    changes.push({
      ...change,
      ownership,
      conflictReason,
    });
  }

  const conflicts = changes.filter((change) => typeof change.conflictReason === "string");

  return {
    changes,
    conflicts,
    projectOnlyFiles,
    skippedUnchangedTemplateFiles: diffResult.skippedUnchangedTemplateFiles,
  };
}
