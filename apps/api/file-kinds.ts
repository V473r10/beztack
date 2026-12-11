/**
 * File kinds and storage of this project (docs/adr/0009).
 *
 * Custom-owned: Template Sync creates this file on the first sync and never
 * overwrites it. Edit it freely: add your own File kinds, change storage.
 *
 * - A File kind fixes the File owner (`organization` or `user`), whether its
 *   Files are public, the types and size it accepts, and how many Pending
 *   Files one owner may hold (`pendingCap`, default 50) and how many Files
 *   it may keep in all (`fileCap`, default 10,000).
 * - Image and document kinds always inspect their uploads: Beztack checks the
 *   real type from the bytes, and re-encodes images without their metadata
 *   (a phone photo's location included). Other kinds can turn it on with
 *   `inspect: true`. SVG is refused unless a kind lists `image/svg+xml`, and
 *   then it is sanitized, because it can carry scripts.
 * - Each storage instance is one backend. Its name is recorded with every
 *   File as its Storage location, so rename it only together with a
 *   migration of the existing Files. A File kind never changes visibility,
 *   so public and private kinds need separate instances.
 * - Each record type you attach Files to is declared under `records`, with
 *   who its records belong to and two checks of yours: who may change the
 *   record (and so its Attachments) and who may read it. Beztack asks only
 *   these checks about a record, and always refuses attaching another File
 *   owner's File. The Active organization the checks receive is one the
 *   caller is a member of, or `null`.
 */
import {
  defineFiles,
  localDiskPrivateStorage,
  localDiskStorage,
  memoryPrivateStorage,
  memoryStorage,
  vercelBlobPrivateStorage,
  vercelBlobPublicStorage,
} from "@beztack/files";

const MB = 1024 * 1024;

export default defineFiles({
  storage: {
    // Production needs Vercel Pro or a backend outside Vercel: on Hobby,
    // going over Vercel Blob's limits disables the whole store.
    public: () => {
      if (process.env.NODE_ENV === "production") {
        return vercelBlobPublicStorage();
      }
      if (process.env.NODE_ENV === "test") {
        return memoryStorage();
      }
      return localDiskStorage(".files");
    },
    // Private Files have no permanent URL: a reader their records allow gets
    // a link that expires shortly. On Vercel Blob they need a store of their
    // own, created private.
    private: () => {
      if (process.env.NODE_ENV === "production") {
        return vercelBlobPrivateStorage();
      }
      if (process.env.NODE_ENV === "test") {
        return memoryPrivateStorage();
      }
      return localDiskPrivateStorage(".files-private");
    },
  },
  kinds: {
    // An example: a public photo an organization shows on its products.
    "product-photo": {
      label: "Product photos",
      owner: "organization",
      visibility: "public",
      storage: "public",
      maxSize: 5 * MB,
      types: ["image/jpeg", "image/png", "image/webp"],
    },
    // An example: a private document of an organization, such as an invoice,
    // readable by whoever may read a record it is attached to.
    "private-document": {
      label: "Private documents",
      owner: "organization",
      visibility: "private",
      storage: "private",
      maxSize: 10 * MB,
      types: ["application/pdf"],
    },
  },
  records: {
    // An example: each organization's one example product, whose id is the
    // organization's id. Your own record types look up the record and check
    // your own rules, such as roles or who created it. Its read check also
    // decides who reads the Private Files attached to it, and may allow
    // people outside the organization, such as a client in a customer portal.
    "example-product": {
      owner: "organization",
      canChange: ({ activeOrganizationId, recordId }) => activeOrganizationId === recordId,
      canRead: ({ activeOrganizationId, recordId }) => activeOrganizationId === recordId,
    },
  },
});
