import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { replaceTextFile } from "./disk.js";
import { parseExcludedModules } from "./left-out-modules.js";
import type { TemplateManifest } from "./types.js";

export const MANIFEST_FILE = "beztack.template.json";

const DEFAULT_MANIFEST: TemplateManifest = {
  templateId: "beztack-core",
  currentVersion: "0.0.0",
  strategyByPath: {
    "**": "mixed",
  },
  appliedMigrations: [],
};

export function getManifestPath(workspaceRoot: string): string {
  return join(workspaceRoot, MANIFEST_FILE);
}

/**
 * Reads the template manifest from the given workspace root.
 * If the manifest file does not exist, returns the default manifest.
 * @param {string} workspaceRoot - The root of the workspace.
 * @returns {Promise<TemplateManifest>} - The template manifest.
 */
export async function readManifest(workspaceRoot: string): Promise<TemplateManifest> {
  const manifestPath = getManifestPath(workspaceRoot);

  try {
    const raw = await readFile(manifestPath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<TemplateManifest>;
    return normalizeManifest(parsed);
  } catch (error) {
    if (isMissingFileError(error)) {
      return DEFAULT_MANIFEST;
    }

    const message = error instanceof Error ? error.message : "Unknown manifest error";
    throw new Error(`Failed to read template manifest at ${manifestPath}: ${message}`);
  }
}

export async function writeManifest(
  workspaceRoot: string,
  manifest: TemplateManifest,
): Promise<void> {
  await replaceTextFile(getManifestPath(workspaceRoot), serializeManifest(manifest));
}

export function serializeManifest(manifest: TemplateManifest): string {
  return `${JSON.stringify(normalizeManifest(manifest), null, 2)}\n`;
}

function normalizeManifest(input: Partial<TemplateManifest>): TemplateManifest {
  return {
    templateId:
      typeof input.templateId === "string" && input.templateId.length > 0
        ? input.templateId
        : DEFAULT_MANIFEST.templateId,
    currentVersion:
      typeof input.currentVersion === "string" && input.currentVersion.length > 0
        ? input.currentVersion
        : DEFAULT_MANIFEST.currentVersion,
    lastAppliedAt: typeof input.lastAppliedAt === "string" ? input.lastAppliedAt : undefined,
    strategyByPath:
      input.strategyByPath && Object.keys(input.strategyByPath).length > 0
        ? input.strategyByPath
        : DEFAULT_MANIFEST.strategyByPath,
    customZones: input.customZones,
    excludedModules: parseExcludedModules(input.excludedModules),
    appliedMigrations: Array.isArray(input.appliedMigrations)
      ? input.appliedMigrations.filter(
          (migration): migration is string => typeof migration === "string" && migration.length > 0,
        )
      : DEFAULT_MANIFEST.appliedMigrations,
  };
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }

  return error.code === "ENOENT";
}
