import { existsSync } from "node:fs";
import { chmod, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { apply, originOf, read, tree, useTemplateSyncTrees } from "./test-support.js";

const TOO_BIG = "does not fit\n";
// Once full, the disk takes only the first bytes of a file with that content.
const disk = vi.hoisted(() => ({ isFull: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...fs,
    writeFile: async (path: string, content: string | Buffer, options?: "utf-8") => {
      if (disk.isFull && String(content) === TOO_BIG) {
        await fs.writeFile(path, "does");
        throw new Error("ENOSPC: no space left on device");
      }
      await fs.writeFile(path, content, options);
    },
  };
});

useTemplateSyncTrees();

describe("a write that fails midway", () => {
  it("leaves no part of an added file behind", async () => {
    const workspace = await tree({ "a.ts": "v1\n", ...originOf({ "a.ts": "v1\n" }) });
    const template = await tree({ "a.ts": "v2\n", "big.ts": TOO_BIG });

    disk.isFull = true;
    await expect(apply(workspace, template)).rejects.toThrow(
      /ENOSPC[\s\S]*Everything it changed was restored/,
    );
    disk.isFull = false;

    expect(await read(workspace, "a.ts")).toBe("v1\n");
    expect(existsSync(join(workspace, "big.ts"))).toBe(false);
  });
});

describe("apply", () => {
  it("keeps the mode of a file it updates", async () => {
    const workspace = await tree({ "run.sh": "v1\n", ...originOf({ "run.sh": "v1\n" }) });
    await chmod(join(workspace, "run.sh"), 0o755);

    await apply(workspace, await tree({ "run.sh": "v2\n" }));

    expect(await read(workspace, "run.sh")).toBe("v2\n");
    expect((await stat(join(workspace, "run.sh"))).mode & 0o777).toBe(0o755);
  });

  it("changes nothing when .beztack is a symbolic link, since a rollback would refuse it", async () => {
    const workspace = await tree({ "a.ts": "v1\n" });
    await symlink(await tree(originOf({ "a.ts": "v1\n" })), join(workspace, ".beztack"));

    await expect(apply(workspace, await tree({ "a.ts": "v2\n" }))).rejects.toThrow(
      /\.beztack is a symbolic link/,
    );

    expect(await read(workspace, "a.ts")).toBe("v1\n");
  });
});
