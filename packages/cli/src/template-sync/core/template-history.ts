import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { getDefaultTemplateRoot, TEMPLATE_BRANCH, TEMPLATE_REPOSITORY } from "./post-checks.js";

const execFileAsync = promisify(execFile);
const HISTORY = "history.git";
const DOWNLOAD_PREFIX = "history-download-";
const DOWNLOAD_TIMEOUT_MS = 60_000;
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
  if (input.templateRoot !== getDefaultTemplateRoot(input.workspaceRoot)) {
    return readFullClone(input.templateRoot).catch(() => null);
  }

  const cache = dirname(input.templateRoot);
  // It can be unreadable: earlier versions left a part when the download was cut.
  const cached = await readShippedFiles(join(cache, HISTORY)).catch(() => null);
  if (cached || input.offline) {
    return cached;
  }
  process.stderr.write("Downloading the Template's history, about 1.5 MB, once...\n");
  try {
    return await downloadHistory(cache);
  } catch (error) {
    process.stderr.write(`Could not download the Template's history: ${describeFailure(error)}\n`);
    return null;
  }
}

async function readFullClone(templateRoot: string): Promise<HasShipped | null> {
  const gitDir = join(templateRoot, ".git");
  if (!existsSync(gitDir)) {
    return null;
  }
  const isShallow = await git(["-C", templateRoot, "rev-parse", "--is-shallow-repository"]);
  return isShallow.trim() === "false" ? readShippedFiles(gitDir) : null;
}

async function readShippedFiles(gitDir: string): Promise<HasShipped> {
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
}

/**
 * Each run downloads into a folder of its own and reads it there. Only a complete
 * history gets the final name, so a cut download or another run cannot break it.
 */
async function downloadHistory(cache: string): Promise<HasShipped> {
  await removeAbandonedDownloads(cache);
  const download = await mkdtemp(join(cache, DOWNLOAD_PREFIX));
  try {
    const clone = join(download, HISTORY);
    const options = ["--bare", "--filter=blob:none", "--single-branch", "--branch"];
    await git(
      ["clone", "--quiet", ...options, TEMPLATE_BRANCH, TEMPLATE_REPOSITORY, clone],
      DOWNLOAD_TIMEOUT_MS,
    );
    const shipped = await readShippedFiles(clone);

    const history = join(cache, HISTORY);
    // Moved, not deleted in place. Either step fails when another run got there
    // first, and then its history is as good as this one.
    await rename(history, join(download, "replaced")).catch(() => undefined);
    await rename(clone, history).catch(() => undefined);
    return shipped;
  } finally {
    await rm(download, { recursive: true, force: true });
  }
}

async function removeAbandonedDownloads(cache: string): Promise<void> {
  for (const name of await readdir(cache)) {
    const path = join(cache, name);
    const info = name.startsWith(DOWNLOAD_PREFIX) ? await stat(path).catch(() => null) : null;
    if (info && Date.now() - info.mtimeMs > 2 * DOWNLOAD_TIMEOUT_MS) {
      await rm(path, { recursive: true, force: true });
    }
  }
}

function describeFailure(error: unknown): string {
  const { killed, stderr, message } = error as Error & { killed?: boolean; stderr?: string };
  if (killed) {
    return `it took more than ${DOWNLOAD_TIMEOUT_MS / 1000} seconds`;
  }
  return stderr?.trim() || message;
}

async function git(args: string[], timeout = 0): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    maxBuffer: MAX_OUTPUT_BYTES,
    timeout,
    // Never wait for a password, nor go to the network to read what is here.
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" },
  });
  return stdout;
}

function gitNameOf(content: Buffer): string {
  return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}
