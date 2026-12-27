import pc from "picocolors";
import { readManifest } from "../core/manifest.js";
import { buildUpdatePlan } from "../core/planner.js";
import { ensureTemplateRoot, resolveTemplateRoot } from "../core/post-checks.js";
import { writePlanReport } from "../core/report.js";
import { readTemplateVersion } from "../core/template-version.js";

interface PlanOptions {
  workspaceRoot: string;
  templateRoot?: string;
  toVersion?: string;
  refresh: boolean;
  offline: boolean;
}

export async function runPlan(options: PlanOptions): Promise<void> {
  const templateRoot = await resolveTemplateRoot({
    workspaceRoot: options.workspaceRoot,
    templateRoot: options.templateRoot,
    refresh: options.refresh,
    offline: options.offline,
  });
  await ensureTemplateRoot(templateRoot);

  const manifest = await readManifest(options.workspaceRoot);
  const detectedVersion = await readTemplateVersion(templateRoot);
  const targetVersion = options.toVersion ?? detectedVersion;

  const plan = await buildUpdatePlan({
    workspaceRoot: options.workspaceRoot,
    templateRoot,
    manifest,
  });
  const reportPath = await writePlanReport(options.workspaceRoot, plan);

  process.stdout.write(
    `${pc.bold("Template update plan")}\n` +
      `- From: ${manifest.currentVersion}\n` +
      `- To: ${targetVersion}\n` +
      `- Changes: ${plan.changes.length}\n` +
      `- Skipped unchanged template files: ${plan.skippedUnchangedTemplateFiles}\n` +
      `- Conflicts: ${plan.conflicts.length}\n` +
      `- Kept project-only files: ${plan.projectOnlyFiles.length}\n` +
      `- Report: ${reportPath}\n`,
  );
}
