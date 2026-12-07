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

/** The quality of re-encoded lossy images. */
export const REENCODE_QUALITY = 90;

/** Image types promotion re-encodes, and how. */
const REENCODERS: Record<string, (image: Sharp) => Sharp> = {
  "image/jpeg": (image) => image.jpeg({ quality: REENCODE_QUALITY }),
  "image/png": (image) => image.png(),
  "image/webp": (image) => image.webp({ quality: REENCODE_QUALITY }),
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

const SVG_TYPE = "image/svg+xml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * An SVG with scripts, event handlers, `javascript:` links and foreign
 * content removed, or `null` when the bytes are not one SVG document.
 * DOMPurify and jsdom load only when a kind that allows SVG receives one.
 */
async function sanitizeSvg(bytes: Uint8Array): Promise<Uint8Array | null> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  const [{ default: createDOMPurify }, { JSDOM }] = await Promise.all([
    import("dompurify"),
    import("jsdom"),
  ]);
  const { window } = new JSDOM("");
  try {
    const body = createDOMPurify(window).sanitize(text, {
      USE_PROFILES: { svg: true, svgFilters: true },
      RETURN_DOM: true,
    });
    const root = body?.firstElementChild;
    if (!(body && root) || body.childElementCount !== 1 || root.tagName.toLowerCase() !== "svg") {
      return null;
    }
    root.setAttribute("xmlns", SVG_NAMESPACE);
    return new TextEncoder().encode(root.outerHTML);
  } finally {
    window.close();
  }
}

/** The real type, from the first bytes. `null` when it is not recognised. */
async function detectType(bytes: Uint8Array): Promise<string | null> {
  return (await fileTypeFromBuffer(bytes))?.mime ?? null;
}

/**
 * Container formats the first bytes cannot tell apart, and the declared types
 * each may stand for: .doc, .xls and .ppt are all Compound File Binary.
 */
const CONTAINER_TYPES: Record<string, readonly string[]> = {
  "application/x-cfb": [
    "application/msword",
    "application/vnd.ms-excel",
    "application/vnd.ms-powerpoint",
  ],
};

/** The declared type, when the detected one is it or a container it may be. */
function matchingType(declaredType: string, detectedType: string | null): string | null {
  if (!detectedType) {
    return null;
  }
  if (detectedType === declaredType) {
    return detectedType;
  }
  return Object.hasOwn(CONTAINER_TYPES, detectedType) &&
    CONTAINER_TYPES[detectedType]?.includes(declaredType)
    ? declaredType
    : null;
}

/** An SVG is text: it has no magic bytes, at most an XML declaration. */
function mayBeSvg(declaredType: string, detectedType: string | null): boolean {
  return declaredType === SVG_TYPE && (detectedType === null || detectedType === "application/xml");
}

function hashed(bytes: Uint8Array, type: string): InspectedFile {
  return { bytes, type, hash: createHash("sha256").update(bytes).digest("hex") };
}

/**
 * Check a Staged upload's bytes against the type the browser declared and
 * return the bytes to store.
 */
export async function inspect(bytes: Uint8Array, declaredType: string): Promise<Inspection> {
  const detectedType = await detectType(bytes);
  if (mayBeSvg(declaredType, detectedType)) {
    const sanitized = await sanitizeSvg(bytes);
    if (!sanitized) {
      return { outcome: "refused", detectedType };
    }
    return { outcome: "accepted", file: hashed(sanitized, SVG_TYPE) };
  }
  const type = matchingType(declaredType, detectedType);
  if (!type) {
    return { outcome: "refused", detectedType };
  }
  let stored = bytes;
  if (type.startsWith("image/")) {
    const reencoded = await reencodeImage(bytes, type);
    if (!reencoded) {
      return { outcome: "refused", detectedType: null };
    }
    stored = reencoded;
  }
  return { outcome: "accepted", file: hashed(stored, type) };
}
