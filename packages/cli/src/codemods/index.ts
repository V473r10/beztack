import { run as removeAiImports } from "./remove-ai-imports.js";
import { run as removeEmailImports } from "./remove-email-imports.js";
import { run as removeOcrImports } from "./remove-ocr-imports.js";
import { run as removePaymentsImports } from "./remove-payments-imports.js";
import { run as removeStateImports } from "./remove-state-imports.js";

/** Imported here by name, so the bundler puts them in the package. */
export const codemods = {
  "remove-ai-imports": removeAiImports,
  "remove-email-imports": removeEmailImports,
  "remove-ocr-imports": removeOcrImports,
  "remove-payments-imports": removePaymentsImports,
  "remove-state-imports": removeStateImports,
};

export type CodemodName = keyof typeof codemods;
