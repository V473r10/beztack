import { isPackageJson } from "./package-json.js";
import type { UpdatePlan } from "./types.js";

/** The lines every command prints about a plan, after its own. */
export function summarizePlan(plan: UpdatePlan, reportPath: string): string {
  return [
    `Skipped unchanged template files: ${plan.skippedUnchangedTemplateFiles}`,
    `Conflicts: ${plan.conflicts.length}`,
    ...describeHeldBack(plan),
    ...describeDetected(plan),
    ...describeExcluded(plan),
    `Kept project-only files: ${plan.projectOnlyFiles.length}`,
    `Report: ${reportPath}`,
  ]
    .map((line) => `- ${line}\n`)
    .join("");
}

/** What to do after carrying out a plan. */
export function describeNextSteps(plan: UpdatePlan): string[] {
  const changesPackages = plan.changes.some(
    (change) =>
      isPackageJson(change.path) &&
      (change.conflictReason === undefined ||
        (change.partialContent ?? change.currentContent) !== change.currentContent),
  );
  return changesPackages ? ["A package.json changed: run `pnpm install`"] : [];
}

function describeDetected({ detectedModules }: UpdatePlan): string[] {
  const names = (isPresent: boolean) =>
    detectedModules.filter((module) => module.isPresent === isPresent).map(({ name }) => name);
  const parts = [
    names(true).length > 0 ? `has ${names(true).join(", ")}` : "",
    names(false).length > 0 ? `left out ${names(false).join(", ")}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? [`Modules found out: ${parts.join("; ")}. The report says how`] : [];
}

function describeExcluded(plan: UpdatePlan): string[] {
  const parts = countExcludedFiles(plan).map(([name, files]) => `${name} (${files})`);
  return parts.length > 0 ? [`Left-out modules: ${parts.join(", ")}`] : [];
}

/** Each left-out module the Template has files for, as `["ai", "12 files"]`. */
export function countExcludedFiles(plan: UpdatePlan): [string, string][] {
  return plan.excludedModules.flatMap((name): [string, string][] => {
    const count = plan.excludedFileCounts[name];
    return count === undefined ? [] : [[name, `${count} ${count === 1 ? "file" : "files"}`]];
  });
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
