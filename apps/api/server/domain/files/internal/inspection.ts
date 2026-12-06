import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import sharp, { type Sharp } from "sharp";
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

/** Image types promotion re-encodes, and how. */
const REENCODERS: Record<string, (image: Sharp) => Sharp> = {
  "image/jpeg": (image) => image.jpeg({ quality: 90 }),
  "image/png": (image) => image.png(),
  "image/webp": (image) => image.webp({ quality: 90 }),
  "image/gif": (image) => image.gif(),
  "image/avif": (image) => image.avif(),
  "image/tiff": (image) => image.tiff(),
};

/**
 * Decode and encode an image again. sharp keeps no metadata unless asked, so
 * location data, camera details and comments are gone; the orientation is
 * applied to the pixels first, so the image still looks the same. `null` when
 * the bytes do not decode.
 */
async function reencodeImage(bytes: Uint8Array, type: string): Promise<Uint8Array | null> {
  const reencode = REENCODERS[type];
  if (!reencode) {
    return null;
  }
  try {
    const image = sharp(bytes, { animated: type === "image/gif" || type === "image/webp" });
    return new Uint8Array(await reencode(image.rotate()).toBuffer());
  } catch {
    return null;
  }
}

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
  if (!detectedType || detectedType !== declaredType) {
    return { outcome: "refused", detectedType };
  }
  let stored = bytes;
  if (detectedType.startsWith("image/")) {
    const reencoded = await reencodeImage(bytes, detectedType);
    if (!reencoded) {
      return { outcome: "refused", detectedType: null };
    }
    stored = reencoded;
  }
  const hash = createHash("sha256").update(stored).digest("hex");
  return { outcome: "accepted", file: { bytes: stored, type: detectedType, hash } };
}
