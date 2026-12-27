import { join } from "node:path";
import { replaceTextFile } from "./disk.js";
import type { UpdatePlan } from "./types.js";

export async function writePlanReport(workspaceRoot: string, plan: UpdatePlan): Promise<string> {
  const reportPath = join(workspaceRoot, "beztack-sync-report.md");
  const lines: string[] = [
    "# Beztack Template Sync Report",
    "",
    `- Total changes: ${plan.changes.length}`,
    `- Conflicts: ${plan.conflicts.length}`,
    `- Kept project-only files: ${plan.projectOnlyFiles.length}`,
    `- Skipped unchanged template files: ${plan.skippedUnchangedTemplateFiles}`,
    "",
    "## Changes",
    "",
  ];

  if (plan.changes.length === 0) {
    lines.push("No changes detected.");
  } else {
    for (const change of plan.changes) {
      const outcome = change.conflictReason === undefined ? "" : ", kept as is";
      lines.push(`- [${change.type}] ${change.path} (${change.ownership}${outcome})`);
    }
  }

  lines.push("", "## Conflicts", "");

  if (plan.conflicts.length === 0) {
    lines.push("No conflicts detected.");
  } else {
    for (const conflict of plan.conflicts) {
      lines.push(`- ${conflict.path}: ${conflict.conflictReason || "unknown conflict"}`);
    }
  }

  if (plan.projectOnlyFiles.length > 0) {
    lines.push("", "## Kept project-only files", "");
    lines.push(...plan.projectOnlyFiles.map((path) => `- ${path}`));
    if (plan.originIsUnproven) {
      lines.push(
        "",
        "An older version of beztack wrote .beztack/origin.json, which cannot show where a file came",
        "from. Some of these may be files the Template removed: delete the ones you do not need.",
      );
    }
  }

  await replaceTextFile(reportPath, `${lines.join("\n")}\n`);
  return reportPath;
}
