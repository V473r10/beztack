import type { Adapter } from "files-sdk";

/**
 * What a Derived project declares in its Custom-owned `apps/api/file-kinds.ts`
 * (docs/adr/0009). The API's Files module reads it; this package only names
 * its shape, so `file-kinds.ts` depends on `@beztack/files` and never on the
 * Template's folder layout.
 */

/**
 * About a minute: how long Files are cached in storage's CDN and how long
 * `/files/<id>` is cached at the edge, so trashing a File or restricting its
 * owner takes effect within that minute.
 */
export const FILE_CACHE_MAX_AGE_SECONDS = 60;

export type FileOwnerType = "organization" | "user";

export type FileVisibility = "public" | "private";

/** A declared purpose for uploads (GLOSSARY.md "File kind"). */
export type FileKindDeclaration = {
  /** Plural, user-visible name used in refusals, e.g. "Product photos". */
  label: string;
  owner: FileOwnerType;
  /** A File never changes visibility. Private unless declared public. */
  visibility: FileVisibility;
  /**
   * Name of the storage instance in `storage` that holds this kind's Files.
   * Its visibility must be the kind's: the Files module refuses a kind
   * stored on an instance of the other visibility.
   */
  storage: string;
  /** Largest accepted File, in bytes. */
  maxSize: number;
  /**
   * Accepted MIME types, exact. SVG is refused in every default kind: it can
   * carry scripts. A kind that allows it gets it sanitized during promotion.
   */
  types: readonly string[];
  /**
   * Stream each upload through Beztack once when it is promoted: count and
   * hash the bytes, detect their real type from the first bytes, and for
   * images re-encode them without metadata. Always on for image and document
   * kinds, whatever this says. Off, promotion is a copy inside storage.
   */
  inspect?: boolean;
  /** Most Pending Files one owner may hold of this kind. Default 50. */
  pendingCap?: number;
  /**
   * Most Files one owner may keep of this kind, in any state but purged,
   * separately from the Storage quota's bytes. Default 10,000.
   */
  fileCap?: number;
};

/**
 * Signs links to Beztack's own `/files/<id>` for a private backend that
 * cannot sign download links itself (`fs` in development, `memory` in
 * tests). Beztack checks the signature and the expiry before it streams the
 * bytes.
 */
export type LinkSigner = {
  /** The signature of `key` until `expiresAt` (ms since the epoch). */
  sign(key: string, expiresAt: number): string;
  verify(key: string, expiresAt: number, signature: string): boolean;
};

type StorageInstanceBase = {
  adapter: Adapter;
  /**
   * `true` when the adapter signs upload links the browser writes to
   * directly (Vercel Blob, S3…). `false` relays the bytes through Beztack's
   * own staging route, for backends with no signer (`fs` in development).
   */
  directUpload: boolean;
  /**
   * Promotion copy, for an adapter whose own `copy` cannot set the short
   * cache time Files are stored with. Defaults to `adapter.copy`.
   */
  copy?: (from: string, to: string, options: { contentType: string }) => Promise<void>;
};

/** A storage instance whose objects anyone with their URL can read. */
export type PublicStorageInstance = StorageInstanceBase & {
  visibility: "public";
  /**
   * How `/files/<id>` answers for a Public File: `redirect` to the adapter's
   * URL, or `stream` the bytes (for `fs`, whose files have no URL).
   */
  serve: "redirect" | "stream";
};

/**
 * A storage instance whose objects have no permanent URL: a reader gets a
 * link that expires shortly.
 */
export type PrivateStorageInstance = StorageInstanceBase & {
  visibility: "private";
  /**
   * Who signs that link: `adapter`, the backend itself (Vercel Blob's
   * presigned URLs), or a `LinkSigner` for a link to Beztack's own
   * `/files/<id>`, which then streams the bytes.
   */
  signing: "adapter" | LinkSigner;
};

/**
 * One storage backend, built from a files-sdk adapter. Its name is the
 * Storage location recorded with each File. An adapter fixes its access when
 * it is created (a Vercel Blob store for good), so an instance is public or
 * private, and only kinds of the same visibility may use it.
 */
export type StorageInstance = PublicStorageInstance | PrivateStorageInstance;

/** What a record type's checks are asked about: one caller and one record. */
export type RecordAccess = {
  userId: string;
  /**
   * The caller's Active organization, already checked: `null` when they have
   * none or are not a member of it.
   */
  activeOrganizationId: string | null;
  recordId: string;
};

/**
 * A record type the Derived project attaches Files to (GLOSSARY.md
 * "Attachment", docs/adr/0008). Beztack makes no permission decisions of its
 * own about a record: these two checks are the only ones it asks.
 */
export type RecordTypeDeclaration = {
  /**
   * Who this record type's records belong to: the caller's Active
   * organization or the caller. Only Files of that same File owner may be
   * attached, so a record never points at another owner's File.
   */
  owner: FileOwnerType;
  /**
   * May the caller change this record? Whoever may change it may add and
   * remove its Attachments. Beztack still refuses an Attachment to a File of
   * another File owner, whatever this answers.
   */
  canChange: (access: RecordAccess) => boolean | Promise<boolean>;
  /**
   * May the caller read this record? Whoever may read it may list its
   * Attachments, and later read the Private Files attached to it.
   */
  canRead: (access: RecordAccess) => boolean | Promise<boolean>;
};

export type FilesDeclaration = {
  storage: Record<string, () => StorageInstance>;
  kinds: Record<string, FileKindDeclaration>;
  /** The record types Files are attached to, by name. Default: none. */
  records?: Record<string, RecordTypeDeclaration>;
};

export function defineFiles<T extends FilesDeclaration>(declaration: T): T {
  return declaration;
}
