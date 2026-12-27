type Json = null | boolean | number | string | Json[] | JsonObject;
interface JsonObject {
  [key: string]: Json;
}

export interface PackageJsonMerge {
  content: string;
  /** Values both sides changed, with both of them. */
  conflicts: string[];
}

interface MergeInput {
  /** The Template's file the project's copy started from, when it is known. */
  base?: string;
  mine: string;
  template: string;
  /** Whose value to use where both changed one. */
  prefer: "mine" | "template";
}

/** Fields that say which package this is. The project's always win. */
const IDENTITY = ["name", "version", "description"];
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];
const CREATED = ["name", "description"];

export function isPackageJson(path: string): boolean {
  return path === "package.json" || path.endsWith("/package.json");
}

/** The file without what `create` filled in, to merge against when nobody else changed it. */
export function withoutCreatedFields(content: string): string {
  const json = parseObject(content);
  return json === null
    ? content
    : serialize(Object.fromEntries(Object.entries(json).filter(([key]) => !CREATED.includes(key))));
}

/** The file as it is when it uses none of them. */
export function withoutDependencies(content: string, names: string[]): string {
  const json = parseObject(content);
  if (json === null) {
    return content;
  }
  let hasChanged = false;
  for (const section of DEPENDENCY_SECTIONS) {
    const dependencies = json[section];
    if (isObject(dependencies)) {
      for (const name of names) {
        hasChanged ||= Object.hasOwn(dependencies, name);
        delete dependencies[name];
      }
    }
  }
  return hasChanged ? serialize(json, content) : content;
}

export function hasDependency(content: string, name: string): boolean {
  const json = parseObject(content);
  return DEPENDENCY_SECTIONS.some((section) => {
    const dependencies = json?.[section];
    return isObject(dependencies) && Object.hasOwn(dependencies, name);
  });
}

/**
 * What to compare against after the project kept its file: the Template's version,
 * except where only the Template changed a value. Nobody decided on those, so they
 * stay as they were, and the next merge still brings them.
 */
export function baseAfterKeeping({ base, mine, template }: Omit<MergeInput, "prefer">): string {
  const from = base === undefined ? null : parseObject(base);
  const ours = parseObject(mine);
  const theirs = parseObject(template);
  if (!from || !ours || !theirs) {
    return template;
  }
  const kept = keepUndecided(from, ours, theirs);
  return isSame(kept, theirs) ? template : serialize(kept);
}

function keepUndecided(from: JsonObject, ours: JsonObject, theirs: JsonObject): JsonObject {
  const result: JsonObject = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(from)])) {
    const [before, mine, template] = [own(from, key), own(ours, key), own(theirs, key)];
    let value = template;
    if (!isSame(mine, template) && isSame(before, mine)) {
      value = before;
    } else if (isObject(mine) && isObject(template)) {
      value = keepUndecided(isObject(before) ? before : {}, mine, template);
    }
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Combines both files value by value. Without a base, a value only the project has
 * stays, and one only the Template has is a conflict: it is either new there, or
 * one the project removed. Returns null when a file is not a JSON object.
 */
export function mergePackageJson(input: MergeInput): PackageJsonMerge | null {
  const mine = parseObject(input.mine);
  const template = parseObject(input.template);
  const base = input.base === undefined ? undefined : parseObject(input.base);
  if (!mine || !template || base === null) {
    return null;
  }

  const conflicts: string[] = [];
  const merged = mergeObjects(base, mine, template, []);

  if (isSame(merged, mine)) {
    return { content: input.mine, conflicts };
  }
  return {
    content: isSame(merged, template) ? input.template : serialize(merged, input.mine),
    conflicts,
  };

  function mergeObjects(
    from: JsonObject | undefined,
    ours: JsonObject,
    theirs: JsonObject,
    path: string[],
  ): JsonObject {
    const ourKeys = Object.keys(ours);
    const keys = [...ourKeys, ...Object.keys(theirs).filter((key) => !Object.hasOwn(ours, key))];
    if (ourKeys.length > 0 && isSame(ourKeys, [...ourKeys].sort())) {
      keys.sort();
    }

    const result: JsonObject = {};
    for (const key of keys) {
      const value = mergeValues(
        from && { value: own(from, key) },
        own(ours, key),
        own(theirs, key),
        [...path, key],
      );
      if (value !== undefined) {
        result[key] = value;
      }
    }
    return result;
  }

  function mergeValues(
    from: { value: Json | undefined } | undefined,
    ours: Json | undefined,
    theirs: Json | undefined,
    path: string[],
  ): Json | undefined {
    if (isSame(ours, theirs)) {
      return ours;
    }
    if (from && isSame(from.value, ours)) {
      return theirs;
    }
    if (from && isSame(from.value, theirs)) {
      return ours;
    }
    if (isObject(ours) && isObject(theirs)) {
      const inner = from && (isObject(from.value) ? from.value : {});
      return mergeObjects(inner, ours, theirs, path);
    }
    if (path.length === 1 && IDENTITY.includes(path[0])) {
      return ours;
    }
    if (!from && theirs === undefined) {
      return ours;
    }
    conflicts.push(
      `${path.join(".")}: ${ours === undefined ? "yours has none" : `yours ${JSON.stringify(ours)}`}, ` +
        (theirs === undefined
          ? "the Template has none"
          : `the Template's ${JSON.stringify(theirs)}`),
    );
    return input.prefer === "mine" ? ours : theirs;
  }
}

function parseObject(content: string): JsonObject | null {
  try {
    const parsed = JSON.parse(content) as Json;
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function serialize(value: JsonObject, like = ""): string {
  const indent = /^\{\r?\n([ \t]+)/.exec(like)?.[1] ?? "  ";
  return `${JSON.stringify(value, null, indent)}\n`;
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(object: JsonObject, key: string): Json | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function isSame(a: Json | undefined, b: Json | undefined): boolean {
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length && keys.every((key) => isSame(own(a, key), own(b, key)))
    );
  }
  return JSON.stringify(a) === JSON.stringify(b);
}
