import { type ModuleDefinition, modules, PAYMENT_PROVIDER_FILES } from "../../modules.js";
import { matchesGlob } from "./ownership.js";
import { withoutDependencies } from "./package-json.js";

interface OptionalPart {
  /** A module, or one payment provider as `payments:<provider>`. */
  name: string;
  /** Its own package, when it has one: without it, the module is not in the project. */
  packageDir?: string;
  globs: string[];
}

const OPTIONAL_PARTS: OptionalPart[] = modules
  .filter((module) => !module.required)
  .flatMap((module) => [
    {
      name: module.name,
      packageDir: module.packageDir,
      globs: [
        ...(module.packageDir ? [`${module.packageDir}/**`] : []),
        ...(module.fileGlobs ?? []),
      ],
    },
    ...(module.name === "payments"
      ? Object.entries(PAYMENT_PROVIDER_FILES).map(([provider, globs]) => ({
          name: `payments:${provider}`,
          globs,
        }))
      : []),
  ]);

/** Throws for a name this version does not know, which could be a typo. */
export function parseExcludedModules(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  const known = OPTIONAL_PARTS.map((part) => part.name);
  const unknown = Array.isArray(value) ? value.filter((name) => !known.includes(name)) : [value];
  if (unknown.length > 0) {
    throw new Error(
      `excludedModules has ${JSON.stringify(unknown[0])}. It takes a list of: ${known.join(", ")}`,
    );
  }
  return value as string[];
}

/**
 * For a project that has no list yet: the parts the Template has and the project
 * has nothing of. One the project was created without, or that is newer than it.
 */
export function detectExcludedModules(templatePaths: string[], projectPaths: string[]): string[] {
  const missing = OPTIONAL_PARTS.filter(({ packageDir, globs }) => {
    const defining = packageDir ? [`${packageDir}/**`] : globs;
    const isPart = (path: string) => defining.some((glob) => matchesGlob(path, glob));
    return templatePaths.some(isPart) && !projectPaths.some(isPart);
  }).map((part) => part.name);

  return missing.filter((name) => {
    const [module] = name.split(":");
    return module === name || !missing.includes(module);
  });
}

/** The left-out part a Template file belongs to. */
export function findExcludedModule(path: string, excluded: string[]): string | undefined {
  return OPTIONAL_PARTS.find(
    ({ name, globs }) => excluded.includes(name) && globs.some((glob) => matchesGlob(path, glob)),
  )?.name;
}

/** The Template's file as the project would get it: without the dependencies of left-out modules. */
export function withoutExcludedDependencies(
  path: string,
  content: string,
  excluded: string[],
): string {
  const usesPackageJson = (module: ModuleDefinition) =>
    module.nxProjects?.some((project) => path === `apps/${project}/package.json`);
  const dependencies = modules
    .filter((module) => excluded.includes(module.name) && usesPackageJson(module))
    .flatMap((module) => module.npmDeps ?? []);
  return dependencies.length > 0 ? withoutDependencies(content, dependencies) : content;
}
