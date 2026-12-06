import { memoryStorage } from "@beztack/files";
import sharp from "sharp";
import type {
  FileKindDeclaration,
  FilesActor,
  FilesDeclaration,
  StorageInstance,
  UploadLink,
} from "./contract";
import { createFiles } from "./implementation";
import type { FileRecord, FileRegistry, UploadRecord } from "./internal/registry";

const MB = 1024 * 1024;

/** The Template's example kind, plus a user-owned one. */
export const TEST_FILE_KINDS: Record<string, FileKindDeclaration> = {
  "product-photo": {
    label: "Product photos",
    owner: "organization",
    visibility: "public",
    storage: "public",
    maxSize: 5 * MB,
    types: ["image/jpeg", "image/png", "image/webp"],
  },
  avatar: {
    label: "Avatars",
    owner: "user",
    visibility: "public",
    storage: "public",
    maxSize: 1 * MB,
    types: ["image/jpeg", "image/png"],
  },
};

/**
 * A real image, small enough for tests. `gps` writes location metadata the
 * way a phone camera does.
 */
export async function testImage(
  format: "jpeg" | "png",
  options: { gps?: boolean; width?: number; height?: number } = {},
): Promise<Uint8Array> {
  let image = sharp({
    create: {
      width: options.width ?? 16,
      height: options.height ?? 8,
      channels: 3,
      background: { r: 200, g: 40, b: 40 },
    },
  })[format]();
  if (options.gps) {
    image = image.withExif({
      IFD0: { Make: "TestPhone" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "34/1 54/1 0/1" },
    });
  }
  return new Uint8Array(await image.toBuffer());
}

/** The File registry over plain arrays. Each call runs without yielding. */
export function createMemoryFileRegistry(): FileRegistry & {
  uploads: UploadRecord[];
  files: FileRecord[];
} {
  const uploads: UploadRecord[] = [];
  const files: FileRecord[] = [];
  const locks = new Map<string, Promise<unknown>>();

  return {
    uploads,
    files,

    async reserveUpload({ upload, cap, inFlightSince }) {
      const sameOwnerAndKind = (row: { ownerType: string; ownerId: string; kind: string }) =>
        row.ownerType === upload.ownerType &&
        row.ownerId === upload.ownerId &&
        row.kind === upload.kind;
      const pending = files.filter((file) => sameOwnerAndKind(file) && file.state === "pending");
      const inFlight = uploads.filter(
        (row) =>
          sameOwnerAndKind(row) && row.status === "uploading" && row.expiresAt > inFlightSince,
      );
      if (pending.length + inFlight.length >= cap) {
        return "cap_reached";
      }
      uploads.push({ ...upload });
      return "reserved";
    },

    async findUpload(uploadId) {
      const upload = uploads.find((row) => row.id === uploadId);
      return upload ? { ...upload } : null;
    },

    async settleUpload(uploadId, decide) {
      const previous = locks.get(uploadId) ?? Promise.resolve();
      const run = previous
        .catch(() => undefined)
        .then(async () => {
          const upload = uploads.find((row) => row.id === uploadId) ?? null;
          const { decision, result } = await decide(upload ? { ...upload } : null);
          if (upload) {
            upload.status = decision.status;
          }
          if (decision.status === "completed") {
            files.push({ ...decision.file });
          }
          return result;
        });
      locks.set(uploadId, run);
      return await run;
    },

    async findFile(fileId) {
      const file = files.find((row) => row.id === fileId);
      return file ? { ...file } : null;
    },

    async sumStoredBytes({ ownerType, ownerId }) {
      return files
        .filter(
          (file) =>
            file.ownerType === ownerType && file.ownerId === ownerId && file.state !== "purged",
        )
        .reduce((total, file) => total + file.size, 0);
    },
  };
}

export type FilesTestWorld = {
  memberships?: Array<{ userId: string; organizationId: string }>;
  kinds?: Record<string, FileKindDeclaration>;
  /** `false` relays uploads through Beztack, like `fs` in development. */
  directUpload?: boolean;
  registry?: FileRegistry;
  now?: Date;
};

/** The Files module over files-sdk's `memory` adapter and an in-memory registry. */
export function createFilesTestModule(world: FilesTestWorld = {}) {
  const instance: StorageInstance = {
    ...memoryStorage(),
    directUpload: world.directUpload ?? true,
  };
  const { adapter } = instance;
  const declaration: FilesDeclaration = {
    storage: { public: () => instance },
    kinds: world.kinds ?? TEST_FILE_KINDS,
  };
  const memberships = world.memberships ?? [];
  let clock = world.now ?? new Date("2026-12-06T12:00:00.000Z");
  let ids = 0;

  const files = createFiles({
    declaration,
    registry: world.registry ?? createMemoryFileRegistry(),
    isMember: async (userId, organizationId) =>
      memberships.some(
        (membership) =>
          membership.userId === userId && membership.organizationId === organizationId,
      ),
    relayUrl: (uploadId) => `http://api.test/api/files/uploads/${uploadId}`,
    now: () => clock,
    newId: () => `id_${String(++ids).padStart(4, "0")}`,
  });

  /** What a browser does with an upload link. */
  const browser = {
    async send(link: UploadLink, bytes: Uint8Array, type?: string) {
      const contentType =
        type ?? (link.method === "PUT" ? link.headers?.["Content-Type"] : undefined) ?? "";
      const url = new URL(link.url);
      if (url.protocol === "memory:") {
        // A signed link writes exactly the key it names.
        const key = `${url.host}${url.pathname}`;
        await adapter.upload(key, bytes, { contentType });
        return;
      }
      const uploadId = url.pathname.split("/").at(-1) ?? "";
      await files.writeStagedUpload({
        uploadId,
        size: bytes.byteLength,
        type: contentType,
        readBody: async () => bytes,
      });
    },
  };

  return {
    ...files,
    browser,
    now: () => clock,
    advance(ms: number) {
      clock = new Date(clock.getTime() + ms);
    },
    /** Request, send and complete in one go. */
    async upload(actor: FilesActor, kind: string, bytes: Uint8Array, type: string) {
      const upload = await files.requestUpload({ actor, kind, size: bytes.byteLength, type });
      await browser.send(upload.link, bytes, type);
      return await files.completeUpload({ actor, uploadId: upload.uploadId });
    },
    storage: {
      async list() {
        return (await adapter.list()).items;
      },
      async bytes(key: string) {
        return new Uint8Array(await (await adapter.download(key)).arrayBuffer());
      },
    },
  };
}
