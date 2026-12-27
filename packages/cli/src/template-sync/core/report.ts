import { join } from "node:path";
import { replaceTextFile } from "./disk.js";
import { getDefaultTemplateRoot } from "./post-checks.js";
import { countExcludedFiles, describeHeldBack } from "./summary.js";
import type { UpdatePlan } from "./types.js";

export async function writePlanReport(
  workspaceRoot: string,
  plan: UpdatePlan,
  templateRoot: string,
): Promise<string> {
  const isCached = templateRoot === getDefaultTemplateRoot(workspaceRoot);
  const templateFlag = isCached ? "" : ` --template-root "${templateRoot}"`;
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
    if (plan.isHistoryMissing) {
      lines.push(
        "",
        "beztack 0.1.0 wrote .beztack/origin.json, which also lists files of your own. To tell which came",
        "from the Template, this needs the Template's history, which it could not read: run it online,",
        "without --offline, or give --template-root a full clone. Until then, files you did not change",
        "are conflicts too, and `keep` on a folder leaves them out.",
      );
    }
    lines.push(
      "",
      "Your version of each of these is in place. For each file or folder:",
      "",
      `- Compare: \`git diff --no-index <path> "${join(templateRoot, "<path>")}"\``,
      `- Take the Template's version: \`beztack template accept <path>${templateFlag}\``,
      `- Keep yours, after bringing over what you want: \`beztack template keep <path>${templateFlag}\`. It is not`,
      "  reported again until the Template changes it.",
    );
  }

  if (plan.detectedModules.length > 0) {
    lines.push("", "## Modules found out", "");
    for (const { name, isPresent, evidence } of plan.detectedModules) {
      lines.push(`- ${name}: ${isPresent ? "in the project" : "left out"}, because ${evidence}`);
    }
    lines.push(
      "",
      "Your project had no list of its modules. An apply writes the ones left out to",
      "`excludedModules` in beztack.template.json. Correct it there if this is wrong.",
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
