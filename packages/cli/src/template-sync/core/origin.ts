import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { replaceTextFile } from "./disk.js";
import { isPackageJson } from "./package-json.js";

export const ORIGIN_FILE = ".beztack/origin.json";

export interface OriginFileEntry {
  /** Empty when the file is the project's own and only happened to match the Template's. */
  projectHash: string;
  templateHash: string;
  /** package.json only: the Template's text, to merge the next version value by value. */
  base?: string;
}

/**
 * Version 2 lists only files that came from the Template, so an update may
 * delete an untouched one. Records without a version were written by 0.1.0,
 * which also listed other files: they prove nothing about a file's source.
 */
export const ORIGIN_VERSION = 2;

export interface Origin {
  version?: number;
  createdAt: string;
  files: Record<string, OriginFileEntry>;
}

export function hashContent(content: string | Buffer): string {
  if (typeof content === "string") {
    return createHash("sha256").update(content, "utf-8").digest("hex");
  }

  return createHash("sha256").update(content).digest("hex");
}

export function isProvenOrigin(origin: Origin): boolean {
  return origin.version === ORIGIN_VERSION;
}

/** What to record about the Template's version of a file. */
export function describeTemplateFile(
  path: string,
  content: string | Buffer,
): Omit<OriginFileEntry, "projectHash"> {
  return {
    templateHash: hashContent(content),
    base: isPackageJson(path) ? content.toString() : undefined,
  };
}

/** The hash to record for a file that `apply` found or updated, not one it added. */
export function recordedProjectHash(entry: OriginFileEntry | undefined, hash: string): string {
  return entry?.projectHash ? hash : "";
}

/** Returns null when there is no record, and "unreadable" for one this version cannot use. */
export async function readOrigin(workspaceRoot: string): Promise<Origin | "unreadable" | null> {
  let raw: string;
  try {
    raw = await readFile(join(workspaceRoot, ORIGIN_FILE), "utf-8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : "unreadable";
  }

  try {
    const parsed = JSON.parse(raw) as Partial<Origin>;
    if (
      typeof parsed.createdAt !== "string" ||
      typeof parsed.files !== "object" ||
      parsed.files === null ||
      (parsed.version !== undefined && parsed.version !== ORIGIN_VERSION)
    ) {
      return "unreadable";
    }
    return parsed as Origin;
  } catch {
    return "unreadable";
  }
}

export async function writeOrigin(workspaceRoot: string, origin: Origin): Promise<void> {
  await replaceTextFile(join(workspaceRoot, ORIGIN_FILE), `${JSON.stringify(origin, null, 2)}\n`);
}
