import { type ModuleDefinition, modules, PAYMENT_PROVIDER_FILES } from "../../modules.js";
import { matchesGlob } from "./ownership.js";
import { hasDependency, isPackageJson, withoutDependencies } from "./package-json.js";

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

export interface DetectedModule {
  name: string;
  isPresent: boolean;
  /** What that was decided from. */
  evidence: string;
}

interface DetectInput {
  templatePaths: string[];
  projectPaths: string[];
  /** Files the project was given by the Template, as far as its record shows. */
  givenPaths: string[];
}

/** For a project that has no list yet: which optional parts of the Template it has. */
export function detectModules(input: DetectInput): DetectedModule[] {
  const project = new Set(input.projectPaths);
  const detected: DetectedModule[] = [];

  for (const part of OPTIONAL_PARTS) {
    const [module] = part.name.split(":");
    const isWholeModuleOut = detected.some(({ name, isPresent }) => name === module && !isPresent);
    const isPart = (path: string) => part.globs.some((glob) => matchesGlob(path, glob));
    const templateFiles = input.templatePaths.filter(isPart);
    if (!isWholeModuleOut && templateFiles.length > 0) {
      const given = input.givenPaths.filter(isPart);
      detected.push({ name: part.name, ...weigh(part, templateFiles, given, project) });
    }
  }
  return detected;
}

/** One file is not enough to go by: a project can have its own at a Template path. */
function weigh(
  part: OptionalPart,
  templateFiles: string[],
  given: string[],
  project: Set<string>,
): Omit<DetectedModule, "name"> {
  if (part.packageDir) {
    const packageJson = `${part.packageDir}/package.json`;
    return project.has(packageJson)
      ? { isPresent: true, evidence: `it has ${packageJson}` }
      : { isPresent: false, evidence: `it has no ${packageJson}` };
  }

  const expected = given.length > 0 ? given : templateFiles;
  const count = expected.filter((path) => project.has(path)).length;
  const source = given.length > 0 ? "files it was given" : "files the Template has for it";
  return {
    isPresent: count * 2 >= expected.length,
    evidence: `it has ${count} of ${expected.length} ${source}`,
  };
}

/** The left-out part a Template file belongs to. */
export function findExcludedModule(path: string, excluded: string[]): string | undefined {
  return OPTIONAL_PARTS.find(
    ({ name, globs }) => excluded.includes(name) && globs.some((glob) => matchesGlob(path, glob)),
  )?.name;
}

/**
 * The text of a Template's file as a project gets it, from `create` and from
 * every update. Both record this text, so what differs is not a change of theirs.
 */
export function asProjectGetsIt(
  path: string,
  content: string,
  excluded: string[],
  mine?: string,
): string {
  if (path === "nx.json") {
    // Beztack's own workspace in Nx Cloud, which would get the project's logs.
    return content.replace(/^[ \t]*"nxCloudId":\s*"[^"]*",?\r?\n/m, "");
  }
  if (isPackageJson(path)) {
    return withoutExcludedDependencies(path, content, excluded, mine);
  }
  if (/^apps\/api\/.*\.tsx?$/.test(path)) {
    return modules
      .filter((module) => excluded.includes(module.name))
      .reduce(
        (text, { standIn }) =>
          standIn
            ? text.replaceAll(`from "${standIn.replaces}"`, `from "${standIn.specifier}"`)
            : text,
        content,
      );
  }
  return content;
}

/**
 * Without the dependencies of left-out modules, except those the project has.
 * Leaving a module out only stops additions.
 */
function withoutExcludedDependencies(
  path: string,
  content: string,
  excluded: string[],
  mine?: string,
): string {
  const usesPackageJson = (module: ModuleDefinition) =>
    module.nxProjects?.some((project) => path === `apps/${project}/package.json`);
  const dependencies = modules
    .filter((module) => excluded.includes(module.name) && usesPackageJson(module))
    .flatMap((module) => module.npmDeps ?? [])
    .filter((name) => mine === undefined || !hasDependency(mine, name));
  return dependencies.length > 0 ? withoutDependencies(content, dependencies) : content;
}
