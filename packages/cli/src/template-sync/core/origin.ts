import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { replaceTextFile } from "./disk.js";

export const ORIGIN_FILE = ".beztack/origin.json";

export interface OriginFileEntry {
  projectHash: string;
  templateHash: string;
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

/** Returns null when there is no record, or none this version can read. */
export async function readOrigin(workspaceRoot: string): Promise<Origin | null> {
  try {
    const raw = await readFile(join(workspaceRoot, ORIGIN_FILE), "utf-8");
    const parsed = JSON.parse(raw) as Partial<Origin>;
    if (
      typeof parsed.createdAt !== "string" ||
      typeof parsed.files !== "object" ||
      parsed.files === null ||
      (parsed.version !== undefined && parsed.version !== ORIGIN_VERSION)
    ) {
      return null;
    }
    return parsed as Origin;
  } catch {
    return null;
  }
}

export async function writeOrigin(workspaceRoot: string, origin: Origin): Promise<void> {
  await replaceTextFile(join(workspaceRoot, ORIGIN_FILE), `${JSON.stringify(origin, null, 2)}\n`);
}
