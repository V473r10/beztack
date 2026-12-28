import { exec as execCb, execFile as execFileCb } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { glob } from "glob";
import { debugLog } from "./debug.js";
import { regenerateEntrypoints } from "./generate-entrypoints.js";
import type { PaymentProvider } from "./modules.js";
import { modules, PAYMENT_PROVIDER_FILES } from "./modules.js";
import { removeModule } from "./remove-module.js";
import { GENERATED } from "./remove-module-code.js";
import { MANIFEST_FILE, readManifest, writeManifest } from "./template-sync/core/manifest.js";
import { getWorkspaceRoot } from "./utils/workspace.js";

const exec = promisify(execCb);
const execFile = promisify(execFileCb);

export interface InitProjectConfig {
  enabledModules: string[];
  paymentProvider?: PaymentProvider;
}

function normalizeConfig(input: string[] | InitProjectConfig): InitProjectConfig {
  if (Array.isArray(input)) {
    return {
      enabledModules: input,
    };
  }

  return input;
}

function getUniqueModules(moduleNames: string[]): string[] {
  return [...new Set(moduleNames)];
}

function shouldEnablePayments(moduleNames: string[]): boolean {
  return moduleNames.includes("payments");
}

function validatePaymentProvider(config: InitProjectConfig): void {
  if (shouldEnablePayments(config.enabledModules) && !config.paymentProvider) {
    throw new Error("Payments module requires --payment-provider (polar or mercadopago)");
  }
}

async function removeFilesByGlob(fileGlobs: string[]): Promise<void> {
  const workspaceRoot = getWorkspaceRoot();

  for (const pattern of fileGlobs) {
    const files = await glob(pattern, { cwd: workspaceRoot });
    for (const file of files) {
      await rm(join(workspaceRoot, file), {
        recursive: true,
        force: true,
      });
    }
  }
}

async function applyProviderPruning(paymentProvider: PaymentProvider): Promise<void> {
  for (const provider of getOtherProviders(paymentProvider)) {
    await removeFilesByGlob(PAYMENT_PROVIDER_FILES[provider]);
  }
}

function getOtherProviders(paymentProvider: PaymentProvider): PaymentProvider[] {
  const providers = Object.keys(PAYMENT_PROVIDER_FILES) as PaymentProvider[];
  return providers.filter((provider) => provider !== paymentProvider);
}

/** Keeps a later `template apply` from adding these files back. */
async function recordExcludedModules(names: string[]): Promise<void> {
  const workspaceRoot = getWorkspaceRoot();
  const manifest = await readManifest(workspaceRoot);
  const excludedModules = [...new Set([...(manifest.excludedModules ?? []), ...names])];
  await writeManifest(workspaceRoot, { ...manifest, excludedModules });
}

async function updateProviderInEnvExamples(paymentProvider: PaymentProvider): Promise<void> {
  const workspaceRoot = getWorkspaceRoot();
  const envFiles = ["apps/api/.env.example", "apps/ui/.env.example"] as const;

  for (const envFile of envFiles) {
    const path = join(workspaceRoot, envFile);
    const original = await readFile(path, "utf-8");

    const updated = original
      .replace(/^PAYMENT_PROVIDER=.*$/m, `PAYMENT_PROVIDER=${paymentProvider}`)
      .replace(/^VITE_PAYMENT_PROVIDER=.*$/m, `VITE_PAYMENT_PROVIDER=${paymentProvider}`);

    if (updated !== original) {
      await writeFile(path, updated, "utf-8");
    }
  }
}

export async function initProject(input: string[] | InitProjectConfig) {
  const config = normalizeConfig(input);
  const enabledModuleNames = getUniqueModules(config.enabledModules);
  validatePaymentProvider(config);

  const allModules = modules;
  const enabledSet = new Set(enabledModuleNames);
  const disabled = allModules.filter((m) => !(m.required || enabledSet.has(m.name)));

  // 1. Remove disabled modules (skip pnpm install for each)
  const changed = new Set([...GENERATED, MANIFEST_FILE]);
  for (const mod of disabled) {
    for (const path of await removeModule(mod.name, { skipInstall: true })) {
      changed.add(path);
    }
  }

  // 2. If payments is enabled, prune non-selected provider routes and sync env examples
  if (shouldEnablePayments(enabledModuleNames) && config.paymentProvider) {
    await applyProviderPruning(config.paymentProvider);
    await updateProviderInEnvExamples(config.paymentProvider);
  }

  const otherProviders =
    shouldEnablePayments(enabledModuleNames) && config.paymentProvider
      ? getOtherProviders(config.paymentProvider)
      : [];
  await recordExcludedModules([
    ...otherProviders.map((provider) => `payments:${provider}`),
    ...disabled.map((mod) => mod.name),
  ]);

  // 2. Regenerate entrypoints (routes, module index, etc.)
  await regenerateEntrypoints();

  // 3. Run a single pnpm install at the workspace root
  const workspaceRoot = getWorkspaceRoot();
  // In CI, pnpm freezes the lockfile, which still has the dependencies just removed.
  await exec("pnpm install --no-frozen-lockfile", { cwd: workspaceRoot });
  await formatFiles(workspaceRoot, [...changed]);
}

/** Leaves the changed files as the project's own `vp check` wants them. */
async function formatFiles(workspaceRoot: string, paths: string[]): Promise<void> {
  const existing = paths.filter((path) => existsSync(join(workspaceRoot, path)));
  try {
    await execFile("pnpm", ["exec", "vp", "fmt", ...existing], { cwd: workspaceRoot });
  } catch (error) {
    // Projects made by 0.1.0 may not have this formatter, and the code works without it.
    debugLog(`Could not format the changed files: ${String(error)}`);
  }
}
