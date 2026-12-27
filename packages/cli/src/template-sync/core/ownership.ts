import type { OwnershipStrategy } from "./types.js";

interface Rule {
  pattern: string;
  strategy: OwnershipStrategy;
}

/**
 * Template files every Derived project owns, whatever its Sync policy says:
 * the Template ships a first copy, and the project's copy is never touched.
 */
export const CUSTOM_OWNED_TEMPLATE_PATHS: readonly string[] = [
  // File kinds and storage (docs/adr/0009).
  "apps/api/file-kinds.ts",
  // Theme values: fonts, colors, radius and shadows (docs/adr/0011).
  "apps/ui/src/theme.css",
];

/** A Template file the project owns but has not received yet: create it. */
export function isMissingCustomOwnedTemplateFile(change: { path: string; type: string }): boolean {
  return change.type === "add" && CUSTOM_OWNED_TEMPLATE_PATHS.includes(normalize(change.path));
}

export function resolveOwnership(
  path: string,
  strategyByPath: Record<string, OwnershipStrategy>,
): OwnershipStrategy {
  if (CUSTOM_OWNED_TEMPLATE_PATHS.includes(normalize(path))) {
    return "custom-owned";
  }

  return findRule(path, strategyByPath)?.strategy ?? "mixed";
}

/** The pattern of the Sync policy rule that decides this path. */
export function findPolicyRule(
  path: string,
  strategyByPath: Record<string, OwnershipStrategy>,
): string | undefined {
  return CUSTOM_OWNED_TEMPLATE_PATHS.includes(normalize(path))
    ? undefined
    : findRule(path, strategyByPath)?.pattern;
}

function findRule(
  path: string,
  strategyByPath: Record<string, OwnershipStrategy>,
): Rule | undefined {
  return Object.entries(strategyByPath)
    .map(([pattern, strategy]) => ({ pattern, strategy }))
    .filter((rule) => matchesGlob(path, rule.pattern))
    .sort((a, b) => scoreRule(b) - scoreRule(a))[0];
}

function scoreRule(rule: Rule): number {
  const wildcardPenalty = (rule.pattern.match(/\*/g) || []).length * 10;
  return rule.pattern.length - wildcardPenalty;
}

export function matchesGlob(path: string, pattern: string): boolean {
  const pathSegments = normalize(path).split("/");
  const patternSegments = normalize(pattern).split("/");
  return matchSegments(pathSegments, patternSegments);
}

function matchSegments(pathSegments: string[], patternSegments: string[]): boolean {
  if (patternSegments.length === 0) {
    return pathSegments.length === 0;
  }

  const [head, ...tail] = patternSegments;

  if (head === "**") {
    if (matchSegments(pathSegments, tail)) {
      return true;
    }

    if (pathSegments.length === 0) {
      return false;
    }

    return matchSegments(pathSegments.slice(1), patternSegments);
  }

  if (pathSegments.length === 0) {
    return false;
  }

  if (!matchSegment(pathSegments[0], head)) {
    return false;
  }

  return matchSegments(pathSegments.slice(1), tail);
}

function matchSegment(pathSegment: string, patternSegment: string): boolean {
  if (patternSegment === "*") {
    return true;
  }

  if (!patternSegment.includes("*")) {
    return pathSegment === patternSegment;
  }

  const escaped = patternSegment.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const regexPattern = `^${escaped.replaceAll("*", ".*")}$`;
  return new RegExp(regexPattern).test(pathSegment);
}

function normalize(value: string): string {
  return value.replaceAll("\\", "/");
}
