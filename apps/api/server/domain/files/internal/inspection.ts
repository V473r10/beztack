import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import type { FileKindDeclaration } from "../contract";

/** Document types: their kinds always inspect, like image kinds. */
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/rtf",
]);
const DOCUMENT_PREFIXES = [
  "application/vnd.openxmlformats-officedocument.",
  "application/vnd.oasis.opendocument.",
];

function isDocumentType(type: string): boolean {
  return DOCUMENT_TYPES.has(type) || DOCUMENT_PREFIXES.some((prefix) => type.startsWith(prefix));
}

/** Whether promotion streams a kind's uploads through Beztack. */
export function inspects(kind: FileKindDeclaration): boolean {
  return (
    kind.inspect === true ||
    kind.types.some((type) => type.startsWith("image/") || isDocumentType(type))
  );
}

/** What promotion stores: the checked bytes, their real type and their hash. */
export type InspectedFile = { bytes: Uint8Array; type: string; hash: string };

export type Inspection =
  | { outcome: "accepted"; file: InspectedFile }
  | { outcome: "refused"; detectedType: string | null };

/** The real type, from the first bytes. `null` when it is not recognised. */
async function detectType(bytes: Uint8Array): Promise<string | null> {
  return (await fileTypeFromBuffer(bytes))?.mime ?? null;
}

/**
 * Check a Staged upload's bytes against the type the browser declared and
 * return the bytes to store.
 */
export async function inspect(bytes: Uint8Array, declaredType: string): Promise<Inspection> {
  const detectedType = await detectType(bytes);
  if (detectedType !== declaredType) {
    return { outcome: "refused", detectedType };
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  return { outcome: "accepted", file: { bytes, type: detectedType, hash } };
}
