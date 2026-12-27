import type { PathBlocker } from "./disk.js";
import type { DetectedModule } from "./left-out-modules.js";
import type { Origin, OriginFileEntry } from "./origin.js";

export type OwnershipStrategy = "template-owned" | "custom-owned" | "mixed";

export interface TemplateManifest {
  templateId: string;
  currentVersion: string;
  lastAppliedAt?: string;
  strategyByPath: Record<string, OwnershipStrategy>;
  customZones?: Record<string, string[]>;
  appliedMigrations: string[];
  /**
   * Optional modules the project does not have, and payment providers as
   * `payments:<provider>`. Undefined until an apply or `init` finds out.
   */
  excludedModules?: string[];
}

export type ChangeType = "add" | "modify" | "delete";

export interface FileChange {
  path: string;
  type: ChangeType;
  currentContent?: string;
  templateContent?: string;
  currentBinaryContent?: Buffer;
  templateBinaryContent?: Buffer;
  isBinary?: boolean;
  /** Hash of the project's copy, to compare with the record. */
  currentHash?: string;
  /** What the origin record says about the file, if it lists it. */
  record?: OriginFileEntry;
  /** Delete only: the origin record does not show that the file came from the Template. */
  projectOnly?: boolean;
  /** Delete only: the Template has a symbolic link here, or in place of this parent folder. */
  templateLink?: string;
  /** package.json only: the Template did not change, but the project has yet to get some of it. */
  isTemplateUnchanged?: boolean;
  /** The record by 0.1.0 lists the file, but nothing shows that it came from the Template. */
  isUnverified?: boolean;
  /** Add only: what sits at the path, or in place of one of its parent folders. */
  blocker?: PathBlocker;
}

export interface PlannedChange extends FileChange {
  ownership: OwnershipStrategy;
  /** Why `apply` leaves this path alone. Changes without one are applied. */
  conflictReason?: string;
  /** The Sync policy rule that alone keeps this change from being applied. */
  heldBackBy?: string;
  /** Both sides combined: protected zones put back, or package.json merged by value. */
  mergedContent?: string;
  /** package.json with a conflict: the project's, plus what could be combined without a doubt. */
  partialContent?: string;
}

export interface UpdatePlan {
  changes: PlannedChange[];
  conflicts: PlannedChange[];
  /** Files the Template lacks and never provided, as far as the origin record shows. Kept. */
  projectOnlyFiles: string[];
  /** The origin record `apply` extends and writes. Null when the project's cannot be read. */
  nextOrigin: Origin | null;
  /** The record is from 0.1.0, which cannot show which files came from the Template. */
  originIsUnproven: boolean;
  skippedUnchangedTemplateFiles: number;
  /** The optional modules the project does not have, recorded or detected. */
  excludedModules: string[];
  /** How the list was found out, for a project that had none. */
  detectedModules: DetectedModule[];
  /** The Template's history was needed to trust a record by 0.1.0, and is not there. */
  isHistoryMissing: boolean;
  /** How many Template files each of them has. None is added. */
  excludedFileCounts: Record<string, number>;
}
