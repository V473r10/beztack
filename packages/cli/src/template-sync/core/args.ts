export interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

/** Flags without a value, so a path after one is never taken for it. */
const BOOLEAN_FLAGS = new Set(["refresh", "offline", "dry-run", "clear-snapshots"]);

export function parseArgs(args: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }

    const flagName = arg.slice(2);
    const next = args[i + 1];
    if (next && !next.startsWith("--") && !BOOLEAN_FLAGS.has(flagName)) {
      flags[flagName] = next;
      i += 1;
      continue;
    }

    flags[flagName] = true;
  }

  return {
    positional,
    flags,
  };
}
