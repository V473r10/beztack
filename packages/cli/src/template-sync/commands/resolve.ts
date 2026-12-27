import { existsSync } from "node:fs";
import pc from "picocolors";
import { keepProjectVersions } from "../core/apply-update.js";
import { readManifest } from "../core/manifest.js";
import { acceptConflicts, buildUpdatePlan } from "../core/planner.js";
import {
  ensureTemplateRoot,
  getDefaultTemplateRoot,
  resolveTemplateRoot,
} from "../core/post-checks.js";
import { writePlanReport } from "../core/report.js";
import { describeNextSteps } from "../core/summary.js";
import type { PlannedChange, UpdatePlan } from "../core/types.js";
import { applyWithSnapshot } from "./apply-with-snapshot.js";

interface ResolveOptions {
  /** Take the Template's version of the files in conflict, or keep the project's. */
  decision: "accept" | "keep";
  workspaceRoot: string;
  /** Files or folders, relative to the project's root. "." is all of it. */
  paths: string[];
  templateRoot?: string;
  refresh: boolean;
  dryRun: boolean;
}

export async function runResolve(options: ResolveOptions): Promise<void> {
  const { workspaceRoot, decision } = options;
  if (options.paths.length === 0) {
    throw new Error(`Give a path to ${decision}, such as a file or folder from the report`);
  }

  // The copy the project last looked at, even an old one: a newer Template
  // could hold changes nobody has reviewed.
  const hasCache = existsSync(getDefaultTemplateRoot(workspaceRoot));
  const templateRoot = await resolveTemplateRoot({
    workspaceRoot,
    templateRoot: options.templateRoot,
    refresh: options.refresh,
    offline: hasCache && !options.refresh,
  });
  await ensureTemplateRoot(templateRoot);

  const manifest = await readManifest(workspaceRoot);
  const plan = await buildUpdatePlan({ workspaceRoot, templateRoot, manifest });
  if (!plan.nextOrigin) {
    throw new Error(
      ".beztack/origin.json cannot be read, so there is nowhere to record this. " +
        "Restore it from Git, or delete it to start a new one.",
    );
  }

  const chosen = selectConflicts(plan, options);
  const accepted =
    decision === "accept" ? await acceptConflicts(workspaceRoot, plan, chosen) : null;
  const refused = accepted?.conflicts ?? [];
  const done = chosen.length - refused.length;
  const lines = [`${decision === "accept" ? "Accepted the Template's" : "Kept yours"}: ${done}`];

  if (options.dryRun) {
    lines.unshift("Dry run: yes");
  } else if (accepted) {
    const { snapshotId } = await applyWithSnapshot({ workspaceRoot, plan: accepted });
    lines.push(`Snapshot: ${snapshotId}`, ...describeNextSteps(accepted));
  } else {
    await keepProjectVersions(workspaceRoot, plan.nextOrigin, chosen);
  }

  if (!options.dryRun) {
    const left = await buildUpdatePlan({ workspaceRoot, templateRoot, manifest });
    const reportPath = await writePlanReport(workspaceRoot, left, templateRoot);
    lines.push(`Conflicts left: ${left.conflicts.length}`, `Report: ${reportPath}`);
  }

  process.stdout.write(
    `${pc.bold(`Template ${decision} finished`)}\n${lines.map((line) => `- ${line}\n`).join("")}`,
  );
  if (refused.length > 0) {
    throw new Error(
      `These could not be accepted. Change them by hand, then use "keep":\n${refused
        .map((change) => `- ${change.path}: ${change.conflictReason}`)
        .join("\n")}`,
    );
  }
}

function selectConflicts(
  plan: UpdatePlan,
  { decision, paths }: Pick<ResolveOptions, "decision" | "paths">,
): PlannedChange[] {
  const chosen = new Set<PlannedChange>();
  const problems: string[] = [];

  for (const given of paths) {
    const path = given
      .replaceAll("\\", "/")
      .replace(/^(\.\/)+/, "")
      .replace(/\/+$/, "");
    const matches = plan.conflicts.filter(
      (change) => path === "." || change.path === path || change.path.startsWith(`${path}/`),
    );
    // The project's own files are only replaced when each is asked for by name.
    const allowed = matches.filter(
      (change) =>
        decision === "keep" || change.ownership !== "custom-owned" || change.path === path,
    );
    for (const change of allowed) {
      chosen.add(change);
    }
    if (matches.length === 0) {
      problems.push(`${given}: no conflict there`);
    } else if (allowed.length === 0) {
      problems.push(`${given}: only custom-owned files there, name each one to accept it`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Nothing was changed.\n${problems.map((line) => `- ${line}`).join("\n")}`);
  }
  return [...chosen];
}
