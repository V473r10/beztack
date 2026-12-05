# File storage runs on files-sdk behind a Beztack-owned gateway

Beztack stores Files through `files-sdk`: one web-standard API over S3, R2, GCS, Azure, Vercel Blob, UploadThing and others, so each Derived project can keep its own storage backend. Browsers upload through the `files-sdk/api` gateway, mounted in `apps/api` with `files-sdk/nitro`. The gateway signs an upload for a declared File kind, the bytes go straight from the browser to storage, and the gateway checks the stored object before `onUploadComplete` records the File in the File registry. Bytes pass through the API only for backends that cannot presign. This keeps uploads clear of Vercel's request-body limit of about 4.5 MB.

The gateway allows only uploads and URLs. It refuses listing, deleting and moving, because it has no hook for deletes: a delete through it would leave the File registry wrong. Beztack's own routes trash and purge Files, update the registry first, and then remove the bytes.

Each Derived project builds its `Files` instances in code, in a Custom-owned Sync seam, with credentials in its Environment contract. An adapter fixes its ACL when it is created, so there is one instance for Public Files and one for Private Files. The Template source defaults to Vercel Blob in production, the `fs` adapter in local development and `memory` in tests. LNCD's seam returns `uploadthing()`. The seam only decides where new Files go: the File registry stores each File's Storage location, so one Derived project can read Files from an old backend while writing new ones to another, and can move them in the background.

## Considered Options

- **UploadThing as Beztack's backend.** It is what LNCD already uses, but it would tie every Derived project to one vendor, and its file router duplicates what File kinds now declare.
- **Beztack's own adapter interface.** It would mean writing and maintaining adapters that files-sdk already ships and tests.
- **Uploads through the API.** It is simpler, but it caps every upload at Vercel's body limit and gives no progress or resumable uploads.
- **Choosing the backend with an env variable** (`files-sdk/loader`). It is convenient, but it cannot build separate public and private instances, cannot attach plugins such as validation, and only runs on Node.js.

## Consequences

- Versioning, share links for Private Files, a file-browser UI and document processing with `@beztack/ocr` are left out for now. files-sdk has plugins and components for each of them, so they can be added later without changing this model.
- Image variants come in a later phase than the first release. They are declared per File kind and cached as derived Files.
- LNCD's existing UploadThing files were uploaded without a `customId`, and the files-sdk adapter addresses files by `customId`. LNCD adopts this with one script. The script sets each existing file's `customId` to its current file key. It also imports each image into the File registry as an attached Public File of kind `product-photo`, owned by the product's organization, with UploadThing as its Storage location. After that, nothing in LNCD treats old images differently from new ones.
