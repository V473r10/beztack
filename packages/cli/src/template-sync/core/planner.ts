import { computeDiff } from "./diff.js";
import { isMissingCustomOwnedTemplateFile, resolveOwnership } from "./ownership.js";
import type { TemplateManifest, UpdatePlan } from "./types.js";

interface BuildPlanInput {
  workspaceRoot: string;
  templateRoot: string;
  manifest: TemplateManifest;
}

export async function buildUpdatePlan(input: BuildPlanInput): Promise<UpdatePlan> {
  const diffResult = await computeDiff(input.workspaceRoot, input.templateRoot);
  const changes = diffResult.changes.map((change) => {
    const ownership = resolveOwnership(change.path, input.manifest.strategyByPath);

    let conflictReason: string | undefined;
    // A Custom-owned Template file the project does not have yet is created
    // from the Template's copy; after that, the project's copy is never touched.
    if (ownership === "custom-owned" && !isMissingCustomOwnedTemplateFile(change)) {
      conflictReason = "custom-owned path must be reviewed manually";
    }

    return {
      ...change,
      ownership,
      conflictReason,
    };
  });

  const conflicts = changes.filter((change) => typeof change.conflictReason === "string");

  return {
    changes,
    conflicts,
    skippedUnchangedTemplateFiles: diffResult.skippedUnchangedTemplateFiles,
  };
}
