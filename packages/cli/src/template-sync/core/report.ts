import { join } from "node:path";
import { replaceTextFile } from "./disk.js";
import { countExcludedFiles, describeHeldBack } from "./summary.js";
import type { UpdatePlan } from "./types.js";

export async function writePlanReport(
  workspaceRoot: string,
  plan: UpdatePlan,
  templateRoot: string,
): Promise<string> {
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
      const kept = change.partialContent === undefined ? ", kept as is" : ", merged in part";
      const outcome = change.conflictReason === undefined ? "" : kept;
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
    for (const line of describeHeldBack(plan)) {
      lines.push("", `${line}.`);
    }
    if (!plan.nextOrigin) {
      lines.push(
        "",
        ".beztack/origin.json cannot be read, so every file that differs is a conflict. Restore it",
        "from Git, or delete it to start a new one.",
      );
    }
    lines.push(
      "",
      "Your version of each of these is in place. For each file or folder:",
      "",
      `- Compare: \`git diff --no-index <path> "${join(templateRoot, "<path>")}"\``,
      "- Take the Template's version: `beztack template accept <path>`",
      "- Keep yours, after bringing over what you want: `beztack template keep <path>`. It is not",
      "  reported again until the Template changes it.",
    );
  }

  const excluded = countExcludedFiles(plan);
  if (excluded.length > 0) {
    lines.push("", "## Left-out modules", "");
    lines.push(...excluded.map(([name, files]) => `- ${name}: ${files} in the Template`));
    lines.push(
      "",
      "Your project does not have these, so their files and dependencies are not added. To bring one",
      "in, take it off `excludedModules` in beztack.template.json after an apply, and apply again.",
    );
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
