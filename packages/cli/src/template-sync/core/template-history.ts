import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { getDefaultTemplateRoot, TEMPLATE_BRANCH, TEMPLATE_REPOSITORY } from "./post-checks.js";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

interface HistoryInput {
  workspaceRoot: string;
  templateRoot: string;
  offline: boolean;
}

/** Tells whether the Template ever shipped this content at this path. */
export type HasShipped = (path: string, content: Buffer) => boolean;

/**
 * Null when the history is not there: a folder without Git, a shallow clone, or
 * no network. The cached Template is shallow, so its history is kept beside it,
 * without the content of the files: Git's name for a file already identifies it.
 */
export async function readTemplateHistory(input: HistoryInput): Promise<HasShipped | null> {
  try {
    const gitDir = await findFullHistory(input);
    if (gitDir === null) {
      return null;
    }
    const log = ["log", "-m", "--raw", "--no-renames", "--no-abbrev", "--format=", "HEAD"];
    const output = await git(["--git-dir", gitDir, "-c", "core.quotePath=false", ...log]);
    const shipped = new Set<string>();
    for (const line of output.split("\n")) {
      // `:<old mode> <new mode> <old name> <new name> <status>\t<path>`
      const [details, path] = line.split("\t");
      const name = details?.split(" ")[3];
      if (name && path) {
        shipped.add(`${name} ${path}`);
      }
    }
    return (path, content) => shipped.has(`${gitNameOf(content)} ${path}`);
  } catch {
    return null;
  }
}

async function findFullHistory(input: HistoryInput): Promise<string | null> {
  if (input.templateRoot !== getDefaultTemplateRoot(input.workspaceRoot)) {
    const gitDir = join(input.templateRoot, ".git");
    if (!existsSync(gitDir)) {
      return null;
    }
    const isShallow = await git(["-C", input.templateRoot, "rev-parse", "--is-shallow-repository"]);
    return isShallow.trim() === "false" ? gitDir : null;
  }

  const history = join(input.templateRoot, "..", "history.git");
  if (!existsSync(history)) {
    if (input.offline) {
      return null;
    }
    const options = [
      "--bare",
      "--filter=blob:none",
      "--single-branch",
      "--branch",
      TEMPLATE_BRANCH,
    ];
    await git(["clone", "--quiet", ...options, TEMPLATE_REPOSITORY, history]).catch(
      async (error: unknown) => {
        await rm(history, { recursive: true, force: true });
        throw error;
      },
    );
  }
  return history;
}

async function git(args: string[]): Promise<string> {
  return (await execFileAsync("git", args, { maxBuffer: MAX_OUTPUT_BYTES })).stdout;
}

function gitNameOf(content: Buffer): string {
  return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}
