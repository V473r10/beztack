import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { initProject } from "../../init-project.js";
import {
  apply,
  type Files,
  ORIGIN,
  oldOriginOf,
  originOf,
  printed,
  templateWithHistory,
  read,
  tree,
  useTemplateSyncTrees,
  write,
} from "./test-support.js";

useTemplateSyncTrees();

// `init` works on the folder it runs in: point it at the test's, and stop it
// before it generates code and installs packages, which need a whole project.
const init = vi.hoisted(() => ({ root: "/nowhere" }));
vi.mock("../../utils/workspace.js", () => ({ getWorkspaceRoot: () => init.root }));
vi.mock("../../generate-entrypoints.js", () => ({
  regenerateEntrypoints: () => Promise.reject(new Error("stop here")),
}));

const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const POLAR = "apps/api/server/routes/api/polar/a.ts";
const MERCADO_PAGO = "apps/api/server/routes/api/payments/mercado-pago/a.ts";
const API = "apps/api/package.json";

const CORE = { "a.ts": "v1\n", "apps/api/server/modules/payments/x.ts": "v1\n" };
const TEMPLATE = {
  ...CORE,
  [POLAR]: "v1\n",
  [MERCADO_PAGO]: "v1\n",
  "packages/ai/index.ts": "v1\n",
  "packages/ai/package.json": "{}\n",
  "apps/ui/src/app/ai/page.tsx": "v1\n",
  "packages/email/index.ts": "v1\n",
  "packages/email/package.json": "{}\n",
  [API]: text({ dependencies: { "@beztack/ai": "1", hono: "1" } }),
};
/** What `create --modules payments,email --payment-provider mercadopago` leaves. */
const PROJECT = {
  ...CORE,
  [MERCADO_PAGO]: "v1\n",
  "packages/email/index.ts": "v1\n",
  "packages/email/package.json": "{}\n",
  [API]: text({ dependencies: { hono: "1" } }),
};
const template2: Files = {
  ...TEMPLATE,
  "a.ts": "v2\n",
  "packages/ai/index.ts": "v2\n",
  "packages/ai/new.ts": "new\n",
  "packages/email/new.ts": "new\n",
  [API]: text({ dependencies: { "@beztack/ai": "2", hono: "2" } }),
};

const readManifest = async (root: string) => JSON.parse(await read(root, "beztack.template.json"));

function prunedOrigin(): Files {
  const record = JSON.parse(String(oldOriginOf(PROJECT)[ORIGIN]));
  record.files[API].templateHash = "the Template's, with every dependency";
  return { [ORIGIN]: JSON.stringify(record) };
}

describe("modules left out at create", () => {
  it("are detected in a project that did not record them, stay out, and are reported", async () => {
    const workspace = await tree({ ...PROJECT, ...prunedOrigin() });

    const { report } = await apply(workspace, await templateWithHistory(TEMPLATE, template2));

    expect(existsSync(join(workspace, "packages/ai"))).toBe(false);
    expect(existsSync(join(workspace, "apps/ui/src/app/ai"))).toBe(false);
    expect(existsSync(join(workspace, POLAR))).toBe(false);
    expect(JSON.parse(await read(workspace, API)).dependencies).toEqual({ hono: "2" });
    expect(await read(workspace, "packages/email/new.ts")).toBe("new\n");
    expect(printed()).toContain("Conflicts: 0");
    expect(printed()).toContain("Left-out modules: payments:polar (1 file), ai (4 files)");
    expect(report).toMatch(/## Left-out modules[\s\S]*- ai: 4 files[\s\S]*excludedModules/);
    expect((await readManifest(workspace)).excludedModules).toEqual(["payments:polar", "ai"]);
  });

  it("come in, with their dependencies, once taken off the list", async () => {
    const workspace = await tree({ ...PROJECT, ...prunedOrigin() });
    const template = await templateWithHistory(TEMPLATE, template2);
    await apply(workspace, template);

    const manifest = await readManifest(workspace);
    await write(workspace, {
      "beztack.template.json": text({ ...manifest, excludedModules: ["payments:polar"] }),
    });
    await apply(workspace, template);

    expect(await read(workspace, "packages/ai/index.ts")).toBe("v2\n");
    expect(JSON.parse(await read(workspace, API)).dependencies).toEqual({
      "@beztack/ai": "2",
      hono: "2",
    });
    expect(existsSync(join(workspace, POLAR))).toBe(false);
    expect((await readManifest(workspace)).excludedModules).toEqual(["payments:polar"]);
  });

  it("leaves out payments as a whole when nothing of it is there", async () => {
    const files = { "a.ts": "v1\n" };
    const workspace = await tree({ ...files, ...originOf(files) });
    await apply(workspace, await tree(TEMPLATE));
    expect((await readManifest(workspace)).excludedModules).toEqual(["payments", "email", "ai"]);
  });

  it("refuses a name it does not know, instead of adding that module", async () => {
    const workspace = await tree({
      ...PROJECT,
      "beztack.template.json": '{"excludedModules":["ia"]}',
    });
    await expect(apply(workspace, await tree(TEMPLATE))).rejects.toThrow(/"ia"/);
  });
});

describe("finding out what a project left out", () => {
  const PAYMENTS = Object.fromEntries(
    ["billing/a.tsx", "billing/b.tsx", "billing/c.tsx"].map((name) => [
      `apps/ui/src/app/${name}`,
      "v1\n",
    ]),
  );
  const template = { "a.ts": "v2\n", ...PAYMENTS, "apps/ui/src/types/polar-pricing.ts": "t\n" };

  it.each([
    ["a record", originOf({ "a.ts": "v1\n" })],
    ["no record", {}],
  ])("does not take one own file for a whole module, with %s", async (_case, origin: Files) => {
    const workspace = await tree({
      "a.ts": "v1\n",
      "apps/ui/src/types/polar-pricing.ts": "mine\n",
      ...origin,
    });

    const { report } = await apply(workspace, await tree(template));

    expect(existsSync(join(workspace, "apps/ui/src/app/billing"))).toBe(false);
    expect((await readManifest(workspace)).excludedModules).toEqual(["payments"]);
    expect(printed()).toContain("Modules found out: left out payments");
    expect(report).toMatch(/- payments: left out, .*1 of 4/);
  });

  it("knows a module from the files `create` gave the project, and says so", async () => {
    const given = { "a.ts": "v1\n", "apps/ui/src/app/billing/a.tsx": "v1\n" };
    const workspace = await tree({ ...given, ...originOf(given) });

    const { report } = await apply(workspace, await tree(template));

    expect(existsSync(join(workspace, "apps/ui/src/app/billing/b.tsx"))).toBe(true);
    expect(report).toMatch(/- payments: in the project, .*1 of 1 files it was given/);
  });

  it("gives a project without email the core files with its own sender", async () => {
    const auth = (body: string) => `import { sendEmail } from "@beztack/email";\n${body}\n`;
    const own = (body: string) => auth(body).replace("@beztack/email", "@/lib/email");
    const files = { "apps/api/auth.ts": own("v1"), "apps/api/lib/email.ts": "mine\n" };
    const workspace = await tree({
      ...files,
      ...originOf({ "apps/api/auth.ts": own("v1") }),
      "beztack.template.json": JSON.stringify({ excludedModules: ["email"] }),
    });

    await apply(
      workspace,
      await tree({ "apps/api/auth.ts": auth("v2"), "apps/api/new.ts": auth("new") }),
    );

    expect(await read(workspace, "apps/api/auth.ts")).toBe(own("v2"));
    expect(await read(workspace, "apps/api/new.ts")).toBe(own("new"));
    expect(await read(workspace, "apps/api/lib/email.ts")).toBe("mine\n");
    expect(printed()).toContain("Conflicts: 0");
  });

  it("never removes a dependency the project has, whatever is left out", async () => {
    const mine = { dependencies: { "@beztack/ai": "1", ai: "5" } };
    const old = { [API]: text(mine), "packages/ai/package.json": "{}\n" };
    const workspace = await tree({ [API]: text(mine), ...originOf(old) });
    const next = { dependencies: { "@beztack/ai": "1", ai: "6", hono: "2", nuqs: "1" } };

    await apply(workspace, await tree({ [API]: text(next), "packages/ai/package.json": "{}\n" }));

    expect((await readManifest(workspace)).excludedModules).toEqual(["ai"]);
    expect(JSON.parse(await read(workspace, API)).dependencies).toEqual(next.dependencies);
  });
});

describe("init", () => {
  it("records what it leaves out", async () => {
    const workspace = await tree({
      ...TEMPLATE,
      "package.json": "{}\n",
      "pnpm-workspace.yaml": "packages: []\n",
      "apps/api/.env.example": "PAYMENT_PROVIDER=polar\n",
      "apps/ui/.env.example": "VITE_PAYMENT_PROVIDER=polar\n",
    });
    init.root = workspace;

    await expect(
      initProject({ enabledModules: ["payments", "email"], paymentProvider: "mercadopago" }),
    ).rejects.toThrow("stop here");

    expect((await readManifest(workspace)).excludedModules).toEqual([
      "payments:polar",
      "ai",
      "ocr",
      "state",
    ]);
    expect(existsSync(join(workspace, POLAR))).toBe(false);
    expect(existsSync(join(workspace, MERCADO_PAGO))).toBe(true);
  });
});
