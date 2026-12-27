import pc from "picocolors";
import { applyUpdatePlan } from "../core/apply-update.js";
import type { ParsedArgs } from "../core/args.js";
import { MANIFEST_FILE, readManifest, serializeManifest, writeManifest } from "../core/manifest.js";
import { hashContent } from "../core/origin.js";
import { buildUpdatePlan } from "../core/planner.js";
import { ensureTemplateRoot, resolveTemplateRoot } from "../core/post-checks.js";
import { writePlanReport } from "../core/report.js";
import { describeNextSteps, summarizePlan } from "../core/summary.js";
import { readTemplateVersion } from "../core/template-version.js";
import { applyWithSnapshot } from "./apply-with-snapshot.js";

interface ApplyOptions {
  workspaceRoot: string;
  parsed: ParsedArgs;
  refresh: boolean;
  offline: boolean;
}

export async function runApply(options: ApplyOptions): Promise<void> {
  const dryRun = options.parsed.flags["dry-run"] === true;
  const requestedTemplateRoot =
    typeof options.parsed.flags["template-root"] === "string"
      ? options.parsed.flags["template-root"]
      : undefined;
  const requestedVersion =
    typeof options.parsed.flags.to === "string" ? options.parsed.flags.to : undefined;

  const templateRoot = await resolveTemplateRoot({
    workspaceRoot: options.workspaceRoot,
    templateRoot: requestedTemplateRoot,
    refresh: options.refresh,
    offline: options.offline,
  });
  await ensureTemplateRoot(templateRoot);

  const manifest = await readManifest(options.workspaceRoot);
  const detectedTemplateVersion = await readTemplateVersion(templateRoot);
  const targetVersion = requestedVersion ?? detectedTemplateVersion;
  const plan = await buildUpdatePlan({
    workspaceRoot: options.workspaceRoot,
    templateRoot,
    manifest,
    offline: options.offline,
  });
  const reportPath = await writePlanReport(options.workspaceRoot, plan, templateRoot);

  const nextManifest = {
    ...manifest,
    currentVersion: targetVersion,
    excludedModules: plan.excludedModules,
    lastAppliedAt: new Date().toISOString(),
    appliedMigrations: [
      ...manifest.appliedMigrations,
      `${manifest.currentVersion}->${targetVersion}`,
    ],
  };
  const { snapshotId, result } = dryRun
    ? {
        snapshotId: "dry-run",
        result: await applyUpdatePlan({ workspaceRoot: options.workspaceRoot, plan, dryRun }),
      }
    : await applyWithSnapshot({
        workspaceRoot: options.workspaceRoot,
        plan,
        alsoAdded: { [MANIFEST_FILE]: hashContent(serializeManifest(nextManifest)) },
        finish: () => writeManifest(options.workspaceRoot, nextManifest),
      });

  process.stdout.write(
    `${pc.bold("Template apply finished")}\n` +
      `- Dry run: ${dryRun ? "yes" : "no"}\n` +
      `- Snapshot: ${snapshotId}\n` +
      `- Applied: ${result.applied}\n` +
      summarizePlan(plan, reportPath) +
      (dryRun
        ? ""
        : describeNextSteps(plan)
            .map((line) => `- ${line}\n`)
            .join("")),
  );
}
