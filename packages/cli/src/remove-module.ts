import { rm } from "node:fs/promises";
import { join } from "node:path";
import { glob } from "glob";
import { modules } from "./modules.js";
import { removeModuleCode } from "./remove-module-code.js";
import { getNxProjectsRootsForModule } from "./utils/get-nx-project-roots.js";
import { removeDepsFromPackageJson } from "./utils/remove-deps.js";
import { getWorkspaceRoot } from "./utils/workspace.js";

interface RemoveModuleOptions {
  skipInstall?: boolean; // Reserved for future use
}

/** Returns the files it changed, besides each package.json. */
export async function removeModule(
  name: string,
  _options: RemoveModuleOptions = {},
): Promise<string[]> {
  const mod = modules.find((m) => m.name === name);
  if (!mod) {
    throw new Error(`Unknown module: ${name}`);
  }
  if (mod.required) {
    throw new Error(`Module ${name} is required and cannot be removed`);
  }

  const workspaceRoot = getWorkspaceRoot();

  // 1. Remove the code that uses it. First, because it stops when it cannot.
  const changed = await removeModuleCode(workspaceRoot, mod);

  // 2. Remove package directory
  await removePackageDir(workspaceRoot, mod.packageDir);

  // 3. Clean package.json from affected Nx projects
  await cleanProjectDependencies(mod);

  // 4. Remove related files
  await removeModuleFiles(workspaceRoot, mod.fileGlobs);
  return changed;
}

async function removePackageDir(workspaceRoot: string, packageDir?: string): Promise<void> {
  if (!packageDir) {
    return;
  }

  await rm(join(workspaceRoot, packageDir), {
    recursive: true,
    force: true,
  });
}

async function cleanProjectDependencies(mod: {
  nxProjects?: string[];
  npmDeps?: string[];
}): Promise<void> {
  if (!(mod.nxProjects && mod.npmDeps?.length)) {
    return;
  }

  const roots = getNxProjectsRootsForModule(mod.nxProjects);
  for (const root of roots) {
    await removeDepsFromPackageJson(root, mod.npmDeps);
  }
}

async function removeModuleFiles(workspaceRoot: string, fileGlobs?: string[]): Promise<void> {
  if (!fileGlobs?.length) {
    return;
  }

  for (const pattern of fileGlobs) {
    const files = await glob(pattern, { cwd: workspaceRoot });
    for (const file of files) {
      await rm(join(workspaceRoot, file), {
        recursive: true,
        force: true,
      });
    }
  }
}
