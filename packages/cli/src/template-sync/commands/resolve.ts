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
  offline?: boolean;
  dryRun: boolean;
}

export async function runResolve(options: ResolveOptions): Promise<void> {
  const { workspaceRoot, decision, offline } = options;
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
    offline: offline || (hasCache && !options.refresh),
  });
  await ensureTemplateRoot(templateRoot);

  const manifest = await readManifest(workspaceRoot);
  const plan = await buildUpdatePlan({ workspaceRoot, templateRoot, manifest, offline });
  if (!plan.nextOrigin) {
    throw new Error(
      ".beztack/origin.json cannot be read, so there is nowhere to record this. " +
        "Restore it from Git, or delete it to start a new one.",
    );
  }

  const { chosen, leftOut } = selectConflicts(plan, options);
  const accepted =
    decision === "accept" ? await acceptConflicts(workspaceRoot, plan, chosen) : null;
  const refused = accepted?.conflicts ?? [];
  const done = chosen.length - refused.length;
  const lines = [
    `${decision === "accept" ? "Accepted the Template's" : "Kept yours"}: ${done}`,
    ...leftOut,
  ];

  if (options.dryRun) {
    lines.unshift("Dry run: yes");
  } else if (accepted) {
    const { snapshotId } = await applyWithSnapshot({ workspaceRoot, plan: accepted });
    lines.push(`Snapshot: ${snapshotId}`, ...describeNextSteps(accepted));
  } else {
    await keepProjectVersions(workspaceRoot, plan.nextOrigin, chosen);
  }

  if (!options.dryRun) {
    const left = await buildUpdatePlan({ workspaceRoot, templateRoot, manifest, offline });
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

/** What the paths cover, and a line about the files a folder does not stand for. */
function selectConflicts(
  plan: UpdatePlan,
  { decision, paths }: Pick<ResolveOptions, "decision" | "paths">,
): { chosen: PlannedChange[]; leftOut: string[] } {
  const chosen = new Set<PlannedChange>();
  const skipped = new Set<PlannedChange>();
  const problems: string[] = [];

  for (const given of paths) {
    const path = given
      .replaceAll("\\", "/")
      .replace(/^(\.\/)+/, "")
      .replace(/\/+$/, "");
    const matches = plan.conflicts.filter(
      (change) => path === "." || change.path === path || change.path.startsWith(`${path}/`),
    );
    const allowed = matches.filter((change) => change.path === path || !needsName(change));
    for (const change of matches) {
      (allowed.includes(change) ? chosen : skipped).add(change);
    }
    if (matches.length === 0) {
      problems.push(`${given}: no conflict there`);
    } else if (allowed.length === 0) {
      problems.push(...describeSkipped(matches).map((line) => `${given}: ${line}`));
    }
  }

  if (problems.length > 0) {
    throw new Error(`Nothing was changed.\n${problems.map((line) => `- ${line}`).join("\n")}`);
  }
  const leftOut = describeSkipped([...skipped].filter((change) => !chosen.has(change)));
  return { chosen: [...chosen], leftOut };

  /**
   * Accepting replaces the project's own files. Keeping one the project never
   * changed would hide the update that its Sync policy holds back, or that
   * waits for the Template's history.
   */
  function needsName(change: PlannedChange): boolean {
    return decision === "accept"
      ? change.ownership === "custom-owned"
      : change.heldBackBy !== undefined || isWaiting(change);
  }

  function isWaiting(change: PlannedChange): boolean {
    return plan.isHistoryMissing && change.isUnverified === true;
  }

  function describeSkipped(changes: PlannedChange[]): string[] {
    if (changes.length === 0) {
      return [];
    }
    if (decision === "accept") {
      return [`Left out: ${changes.length} custom-owned. Name each one to accept it`];
    }
    const lines: string[] = [];
    const waiting = changes.filter(isWaiting);
    if (waiting.length > 0) {
      lines.push(
        `Left out: ${waiting.length} that look unchanged, but only the Template's history can tell. ` +
          "Run it online, or name each one to keep it",
      );
    }
    const heldBack = changes.filter((change) => !isWaiting(change));
    if (heldBack.length > 0) {
      const rules = new Set(heldBack.map((change) => `"${change.heldBackBy}": "custom-owned"`));
      lines.push(
        `Left out: ${heldBack.length} that you did not change, held back by ${[...rules].join(", ")}. ` +
          "Change that in beztack.template.json to receive them, or name each one to keep it",
      );
    }
    return lines;
  }
}
