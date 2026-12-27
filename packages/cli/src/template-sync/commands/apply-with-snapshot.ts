import { type ApplyResult, applyUpdatePlan, hashAddedFiles } from "../core/apply-update.js";
import { createSnapshot, rollbackSnapshot } from "../core/snapshot.js";
import type { UpdatePlan } from "../core/types.js";
import { describeFailedRollback, describeKept } from "./rollback.js";

interface ApplyWithSnapshotInput {
  workspaceRoot: string;
  plan: UpdatePlan;
  /** Path and hash of other files `finish` may create, for a rollback to remove. */
  alsoAdded?: Record<string, string>;
  finish?: () => Promise<void>;
}

/** Carries out a plan, and puts everything back if any part of it fails. */
export async function applyWithSnapshot(
  input: ApplyWithSnapshotInput,
): Promise<{ snapshotId: string; result: ApplyResult }> {
  const { workspaceRoot, plan } = input;
  const snapshotId = await createSnapshot(workspaceRoot, {
    ...hashAddedFiles(plan),
    ...input.alsoAdded,
  });

  try {
    const result = await applyUpdatePlan({ workspaceRoot, plan, dryRun: false });
    await input.finish?.();
    return { snapshotId, result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const rollback = await rollbackSnapshot(workspaceRoot, snapshotId).catch(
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
