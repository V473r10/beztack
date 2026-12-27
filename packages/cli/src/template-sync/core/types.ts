export type OwnershipStrategy = "template-owned" | "custom-owned" | "mixed";

export interface TemplateManifest {
  templateId: string;
  currentVersion: string;
  lastAppliedAt?: string;
  strategyByPath: Record<string, OwnershipStrategy>;
  customZones?: Record<string, string[]>;
  appliedMigrations: string[];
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
  /** The origin record lists the file and the project changed it since. */
  userModified?: boolean;
  /** Delete only: the origin record does not show that the file came from the Template. */
  projectOnly?: boolean;
}

export interface PlannedChange extends FileChange {
  ownership: OwnershipStrategy;
  conflictReason?: string;
}

export interface UpdatePlan {
  changes: PlannedChange[];
  conflicts: PlannedChange[];
  /** Files the Template lacks and never provided, as far as the origin record shows. Kept. */
  projectOnlyFiles: string[];
  skippedUnchangedTemplateFiles: number;
}
