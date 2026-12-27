import type { ParsedArgs } from "../core/args.js";
import { clearSnapshots, type RollbackResult, rollbackSnapshot } from "../core/snapshot.js";

interface RollbackOptions {
  workspaceRoot: string;
  parsed: ParsedArgs;
}

export async function runRollback(options: RollbackOptions): Promise<void> {
  const snapshotId =
    typeof options.parsed.flags.snapshot === "string" ? options.parsed.flags.snapshot : undefined;

  if (!snapshotId) {
    throw new Error("Missing --snapshot <id> for rollback");
  }

  const result = await rollbackSnapshot(options.workspaceRoot, snapshotId);

  if (result.isOldSnapshot) {
    process.stdout.write(
      `Snapshot ${snapshotId} was taken by beztack 0.1.0, which did not record whether it finished ` +
        "or which files it added. No file was removed, and .beztack/origin.json was not restored: " +
        "bring that file back from Git.\n",
    );
  }
  if (result.kept.length > 0) {
    process.stdout.write(
      `Kept ${result.kept.length} files created or changed since the snapshot:\n${toList(result.kept)}`,
    );
  }
  if (result.failed.length > 0) {
    throw new Error(describeFailedRollback(snapshotId, result));
  }

  if (options.parsed.flags["clear-snapshots"] === true) {
    await clearSnapshots(options.workspaceRoot);
  }

  process.stdout.write(`Rollback completed from snapshot ${snapshotId}\n`);
}

export function describeFailedRollback(snapshotId: string, result: RollbackResult): string {
  return (
    `Rollback from snapshot ${snapshotId} is not complete. Everything else was restored. ` +
    `Fix these paths and run it again:\n${toList(result.failed.map(({ path, reason }) => `${path}: ${reason}`))}`
  );
}

function toList(lines: string[]): string {
  return lines.map((line) => `- ${line}\n`).join("");
}
