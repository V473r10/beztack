import { rm } from "node:fs/promises";
import { join } from "node:path";
import { glob } from "glob";
import { type CodemodName, codemods } from "./codemods/index.js";
import { modules } from "./modules.js";
import { getNxProjectsRootsForModule } from "./utils/get-nx-project-roots.js";
import { removeDepsFromPackageJson } from "./utils/remove-deps.js";
import { getWorkspaceRoot } from "./utils/workspace.js";

interface RemoveModuleOptions {
  skipInstall?: boolean; // Reserved for future use
}

export async function removeModule(name: string, _options: RemoveModuleOptions = {}) {
  const mod = modules.find((m) => m.name === name);
  if (!mod) {
    throw new Error(`Unknown module: ${name}`);
  }
  if (mod.required) {
    throw new Error(`Module ${name} is required and cannot be removed`);
  }

  const workspaceRoot = getWorkspaceRoot();

  // 1. Remove package directory
  await removePackageDir(workspaceRoot, mod.packageDir);

  // 2. Clean package.json from affected Nx projects
  await cleanProjectDependencies(mod);

  // 3. Remove related files
  await removeModuleFiles(workspaceRoot, mod.fileGlobs);

  // 4. Run codemods
  await runCodemods(mod.codemods);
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

async function runCodemods(names: CodemodName[] = []): Promise<void> {
  for (const name of names) {
    try {
      await codemods[name]();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Codemod ${name} failed, so the project still has code of a module it does not have: ${message}`,
        { cause: error },
      );
    }
  }
}
