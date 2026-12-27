import pc from "picocolors";
import { applyUpdatePlan, hashAddedFiles } from "../core/apply-update.js";
import type { ParsedArgs } from "../core/args.js";
import { MANIFEST_FILE, readManifest, serializeManifest, writeManifest } from "../core/manifest.js";
import { hashContent } from "../core/origin.js";
import { buildUpdatePlan } from "../core/planner.js";
import { ensureTemplateRoot, resolveTemplateRoot } from "../core/post-checks.js";
import { writePlanReport } from "../core/report.js";
import { createSnapshot, rollbackSnapshot } from "../core/snapshot.js";
import { readTemplateVersion } from "../core/template-version.js";
import { describeFailedRollback, describeKept } from "./rollback.js";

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
  });
  const reportPath = await writePlanReport(options.workspaceRoot, plan);

  const nextManifest = {
    ...manifest,
    currentVersion: targetVersion,
    lastAppliedAt: new Date().toISOString(),
    appliedMigrations: [
      ...manifest.appliedMigrations,
      `${manifest.currentVersion}->${targetVersion}`,
    ],
  };
  const snapshotId = dryRun
    ? "dry-run"
    : await createSnapshot(options.workspaceRoot, {
        ...hashAddedFiles(plan),
        [MANIFEST_FILE]: hashContent(serializeManifest(nextManifest)),
      });

  try {
    const result = await applyUpdatePlan({
      workspaceRoot: options.workspaceRoot,
      plan,
      dryRun,
    });

    if (!dryRun) {
      await writeManifest(options.workspaceRoot, nextManifest);
    }

    process.stdout.write(
      `${pc.bold("Template apply finished")}\n` +
        `- Dry run: ${dryRun ? "yes" : "no"}\n` +
        `- Snapshot: ${snapshotId}\n` +
        `- Applied: ${result.applied}\n` +
        `- Skipped: ${result.skipped}\n` +
        `- Skipped unchanged template files: ${plan.skippedUnchangedTemplateFiles}\n` +
        `- Conflicts: ${result.conflicts.length}\n` +
        `- Kept project-only files: ${plan.projectOnlyFiles.length}\n` +
        `- Report: ${reportPath}\n`,
    );
  } catch (error) {
    if (dryRun) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    const rollback = await rollbackSnapshot(options.workspaceRoot, snapshotId).catch(
      (rollbackError: unknown) => {
        const reason = rollbackError instanceof Error ? rollbackError.message : rollbackError;
        throw new Error(`Apply failed: ${message}\nNothing was restored: ${reason}`, {
          cause: error,
        });
      },
    );
    process.stdout.write(describeKept(rollback));
    throw new Error(
      rollback.failed.length > 0
        ? `Apply failed: ${message}\n${describeFailedRollback(snapshotId, rollback)}`
        : `Apply failed: ${message}\nEverything it changed was restored from snapshot ${snapshotId}.`,
      { cause: error },
    );
  }
}
