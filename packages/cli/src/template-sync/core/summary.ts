import type { UpdatePlan } from "./types.js";

/** The lines every command prints about a plan, after its own. */
export function summarizePlan(plan: UpdatePlan, reportPath: string): string {
  return [
    `Skipped unchanged template files: ${plan.skippedUnchangedTemplateFiles}`,
    `Conflicts: ${plan.conflicts.length}`,
    ...describeHeldBack(plan),
    `Kept project-only files: ${plan.projectOnlyFiles.length}`,
    `Report: ${reportPath}`,
  ]
    .map((line) => `- ${line}\n`)
    .join("");
}

/** One line for each Sync policy rule that is all that stops some changes. */
export function describeHeldBack(plan: UpdatePlan): string[] {
  const countByRule = new Map<string, number>();
  for (const { heldBackBy } of plan.changes) {
    if (heldBackBy !== undefined) {
      countByRule.set(heldBackBy, (countByRule.get(heldBackBy) ?? 0) + 1);
    }
  }
  return [...countByRule].map(
    ([rule, count]) =>
      `"${rule}": "custom-owned" holds back ${count} of them, in files the project did not change. ` +
      'To receive those, set it to "mixed" in beztack.template.json',
  );
}
