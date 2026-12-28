import { exec, execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  cancel,
  confirm,
  group,
  isCancel,
  multiselect,
  select,
  spinner,
  text,
} from "@clack/prompts";
import { debugLog, debugOutput } from "./debug.js";
import { initProject } from "./init-project.js";
import type { PaymentProvider } from "./modules.js";
import { modules } from "./modules.js";
import { applyAppName } from "./app-name.js";
import {
  applyRegionalDefaults,
  normalizeCurrencyCode,
  type RegionalDefaults,
  requireRegionalDefaults,
  validateCurrencyCode,
  validateLocale,
} from "./regional-defaults.js";
import { isTemplateExcludedPath } from "./template-excludes.js";
import {
  describeTemplateFile,
  hashContent,
  ORIGIN_VERSION,
  type Origin,
  type OriginFileEntry,
  writeOrigin,
} from "./template-sync/core/origin.js";
import { asProjectGetsIt } from "./template-sync/core/left-out-modules.js";
import { readManifest } from "./template-sync/core/manifest.js";
import { TEMPLATE_REPOSITORY } from "./template-sync/core/post-checks.js";
import { isBinaryFileContent } from "./utils/file-content.js";

/** What the Template has, by path. */
type TemplateFiles = Map<string, string | Buffer>;

const execAsyncBase = promisify(exec);
const execFileAsync = promisify(execFile);
const PROJECT_NAME_REGEX = /^[a-z0-9-]+$/;
const BYTES_PER_KB = 1024;
const KB_PER_MB = 1024;
const BUFFER_SIZE_MB = 10;
const MAX_BUFFER = BUFFER_SIZE_MB * KB_PER_MB * BYTES_PER_KB;

interface ExecOptions {
  cwd?: string;
  maxBuffer?: number;
  encoding?: BufferEncoding;
}

async function execAsync(
  command: string,
  options?: ExecOptions,
): Promise<{ stdout: string; stderr: string }> {
  debugLog(`Executing: ${command}`);
  const result = await execAsyncBase(command, {
    maxBuffer: MAX_BUFFER,
    encoding: "utf-8",
    ...options,
  });
  const stdout = String(result.stdout);
  const stderr = String(result.stderr);
  debugOutput(command, stdout, stderr);
  return { stdout, stderr };
}

interface ProjectConfig {
  name: string;
  description: string;
  initializeGit: boolean;
  installDependencies: boolean;
  initializeModules: boolean;
  nonInteractive: boolean;
  templateSource: string;
  /** The tag or branch of the Template. Without it, what a custom source has checked out. */
  templateRef?: string;
  selectedModules?: string[];
  paymentProvider?: PaymentProvider;
  regionalDefaults: RegionalDefaults;
}

export interface CreateProjectOptions {
  name?: string;
  description?: string;
  initializeGit?: boolean;
  installDependencies?: boolean;
  initializeModules?: boolean;
  nonInteractive?: boolean;
  templateSource?: string;
  templateRef?: string;
  selectedModules?: string[];
  paymentProvider?: PaymentProvider;
  /** ISO 4217 code written as DEFAULT_CURRENCY. Required when non-interactive. */
  defaultCurrency?: string;
  /** BCP 47 tag written as DEFAULT_LOCALE. Required when non-interactive. */
  defaultLocale?: string;
}

export async function createProject(options: CreateProjectOptions = {}) {
  const config = await getProjectConfig(options);
  const projectDir = resolve(process.cwd(), config.name);
  const problem = findFolderProblem(config.name);
  if (problem) {
    throw new Error(problem);
  }

  const templateDir = await mkdtemp(join(tmpdir(), "beztack-template-"));
  try {
    await cloneTemplate(templateDir, config);
    await buildProject(projectDir, templateDir, config);
  } finally {
    await rm(templateDir, { recursive: true, force: true });
  }

  const steps = [
    `cd ${config.name}`,
    // Configuring the modules installs too.
    ...(config.installDependencies || config.initializeModules ? [] : ["pnpm install"]),
    "cp apps/api/.env.example apps/api/.env",
    "cp apps/ui/.env.example apps/ui/.env",
    "cp apps/docs/.env.example apps/docs/.env",
    "# Fill in the .env files. The next command needs DATABASE_URL in apps/api/.env",
    "pnpm db:migrate",
    "pnpm dev",
  ];
  process.stdout.write(`\nNext steps:\n${steps.map((step) => `  ${step}\n`).join("")}\n`);
}

async function buildProject(
  projectDir: string,
  templateDir: string,
  config: ProjectConfig,
): Promise<void> {
  try {
    const templateFiles = await createProjectStructure(projectDir, templateDir, config);
    if (config.installDependencies) {
      await installDependencies(projectDir);
    }
    if (config.initializeModules) {
      await configureModules(projectDir, config);
    }
    await generateOrigin(projectDir, templateFiles);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${message}\n\nThe project in ${projectDir} is not finished. Delete it before you run create again.`,
      { cause: error },
    );
  }

  if (config.initializeGit) {
    await initializeGit(projectDir);
  }
}

/** Creating over someone's files would replace or delete them. */
function findFolderProblem(name: string): string | undefined {
  const path = resolve(process.cwd(), name);
  try {
    return readdirSync(path).length > 0
      ? `${path} already exists and is not empty. Use another name, or an empty folder`
      : undefined;
  } catch (error) {
    const isFree = (error as NodeJS.ErrnoException).code === "ENOENT";
    return isFree ? undefined : `${path} cannot be used: ${String(error)}`;
  }
}

/** Each version of the CLI knows the Template of its own release, not what main has later. */
async function getReleaseTag(): Promise<string> {
  const manifest = await readFile(new URL("../package.json", import.meta.url), "utf-8");
  return `v${JSON.parse(manifest).version}`;
}

async function cloneTemplate(
  templateDir: string,
  { templateSource, templateRef }: ProjectConfig,
): Promise<void> {
  const spin = spinner();
  spin.start(`Cloning ${templateSource}${templateRef ? ` at ${templateRef}` : ""}`);
  try {
    const ref = templateRef ? [`--branch=${templateRef}`] : [];
    await execFileAsync(
      "git",
      ["clone", "--quiet", "--depth", "1", ...ref, "--", templateSource, templateDir],
      { env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" } },
    );
    spin.stop("Template cloned");
  } catch (error) {
    spin.stop("Failed to clone the Template");
    const { stderr = "", message } = error as Error & { stderr?: string };
    if (/Remote branch .* not found/.test(stderr)) {
      throw new Error(
        `${templateSource} has no tag or branch "${templateRef}". Nothing was created. ` +
          "Choose one it has with --template-ref, such as --template-ref main, " +
          "or use a released version of beztack.",
        { cause: error },
      );
    }
    throw new Error(`Could not clone ${templateSource}: ${stderr.trim() || message}`, {
      cause: error,
    });
  }
}

/** What to clone: a custom source is used as it is, unless a ref is given. */
async function chooseTemplate(options: CreateProjectOptions) {
  const { templateSource, templateRef } = options;
  return {
    templateSource: templateSource ?? TEMPLATE_REPOSITORY,
    templateRef: templateRef ?? (templateSource ? undefined : await getReleaseTag()),
  };
}

async function getProjectConfig(options: CreateProjectOptions): Promise<ProjectConfig> {
  if (options.nonInteractive === true) {
    const name = options.name ?? "my-beztack-app";
    const initializeModules = options.initializeModules ?? true;
    if (
      initializeModules &&
      options.selectedModules?.includes("payments") &&
      !options.paymentProvider
    ) {
      throw new Error("Payments module requires --payment-provider (polar or mercadopago)");
    }
    const validationError = validateProjectName(name);
    if (typeof validationError === "string") {
      throw new Error(`Invalid project name "${name}": ${validationError}`);
    }

    // No regional default is built in: a scripted create must say which.
    const regionalDefaults = requireRegionalDefaults({
      currency: options.defaultCurrency,
      locale: options.defaultLocale,
    });

    return {
      name,
      description: options.description ?? "",
      initializeGit: options.initializeGit ?? true,
      installDependencies: options.installDependencies ?? true,
      initializeModules,
      nonInteractive: true,
      ...(await chooseTemplate(options)),
      selectedModules: options.selectedModules,
      paymentProvider: options.paymentProvider,
      regionalDefaults,
    };
  }

  const config = await group(
    {
      name: () =>
        text({
          message: "Project name:",
          placeholder: "my-beztack-app",
          validate: (value) => validateProjectName(value) ?? findFolderProblem(value),
        }),
      description: () =>
        text({
          message: "Project description:",
          placeholder: "My awesome Beztack project",
        }),
      defaultCurrency: () =>
        text({
          message: "Default currency (ISO 4217, used when a price has none):",
          placeholder: "e.g. USD, EUR, UYU",
          initialValue: options.defaultCurrency,
          validate: validateCurrencyCode,
        }),
      defaultLocale: () =>
        text({
          message: "Default locale (BCP 47, for prices and dates):",
          placeholder: "e.g. en-US, es-UY, pt-BR",
          initialValue: options.defaultLocale,
          validate: validateLocale,
        }),
      initializeGit: () =>
        confirm({
          message: "Initialize Git repository?",
          initialValue: true,
        }),
      installDependencies: () =>
        confirm({
          message: "Install dependencies?",
          initialValue: true,
        }),
      initializeModules: () =>
        confirm({
          message: "Configure optional modules now?",
          initialValue: true,
        }),
    },
    {
      onCancel: () => {
        cancel("Operation cancelled");
        process.exit(0);
      },
    },
  );

  const { defaultCurrency, defaultLocale, ...answers } = config as Omit<
    ProjectConfig,
    "nonInteractive" | "templateSource" | "templateRef" | "regionalDefaults"
  > & { defaultCurrency: string; defaultLocale: string };

  return {
    ...answers,
    regionalDefaults: {
      currency: normalizeCurrencyCode(defaultCurrency),
      locale: defaultLocale.trim(),
    },
    nonInteractive: false,
    ...(await chooseTemplate(options)),
    // Asked before anything is created, so that cancelling leaves nothing behind.
    ...(answers.initializeModules ? await askForModules() : {}),
  };
}

function validateProjectName(value: string): string | undefined {
  if (!value) {
    return "Project name is required";
  }
  if (!PROJECT_NAME_REGEX.test(value)) {
    return "Project name must be lowercase with hyphens";
  }
  return;
}

async function configureModules(projectDir: string, config: ProjectConfig): Promise<void> {
  process.chdir(projectDir);
  const required = modules.filter((module) => module.required).map((module) => module.name);

  const spin = spinner();
  spin.start("Configuring modules...");
  try {
    await initProject({
      enabledModules: [...required, ...(config.selectedModules ?? [])],
      paymentProvider: config.paymentProvider,
    });
    spin.stop("Modules configured");
  } catch (error) {
    spin.stop("Failed to configure modules");
    throw error;
  }
}

async function askForModules(): Promise<
  Pick<ProjectConfig, "selectedModules" | "paymentProvider">
> {
  const selectedModules = await multiselect({
    message: "Select the modules you want to include:",
    options: modules
      .filter((module) => !module.required)
      .map((module) => ({ value: module.name, label: module.label, hint: module.description })),
    required: false,
  });
  if (isCancel(selectedModules)) {
    cancel("Operation cancelled.");
    process.exit(0);
  }
  if (!selectedModules.includes("payments")) {
    return { selectedModules };
  }

  const paymentProvider = await select<PaymentProvider>({
    message: "Select the payment provider:",
    options: [
      { value: "polar", label: "Polar", hint: "Better Auth checkout + portal workflow" },
      {
        value: "mercadopago",
        label: "Mercado Pago",
        hint: "Mercado Pago native plans and payment flows",
      },
    ],
  });
  if (isCancel(paymentProvider)) {
    cancel("Operation cancelled.");
    process.exit(0);
  }
  return { selectedModules, paymentProvider };
}

async function createProjectStructure(
  projectDir: string,
  templateDir: string,
  config: ProjectConfig,
): Promise<TemplateFiles> {
  const spin = spinner();
  spin.start("Creating project structure");

  try {
    await mkdir(projectDir, { recursive: true });
    const templateFiles: TemplateFiles = new Map();
    await copyDir({ src: templateDir, dest: projectDir, config, templateFiles });

    // Update package.json with project info
    const packageJsonPath = join(projectDir, "package.json");
    const template = JSON.parse(await readFile(packageJsonPath, "utf-8"));
    // In the order the project's formatter wants.
    const order = { name: "", version: "", description: "" };
    const packageJson = {
      ...order,
      ...template,
      name: config.name,
      version: template.version,
      description: config.description || "",
    };

    await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf-8");

    spin.stop("Project structure created");
    return templateFiles;
  } catch (error) {
    spin.stop("Failed to create project structure");
    throw error;
  }
}

interface CopyDirOptions {
  src: string;
  dest: string;
  config: ProjectConfig;
  relativePath?: string;
  templateFiles: TemplateFiles;
}

async function copyDir(options: CopyDirOptions) {
  const { src, dest, config, relativePath = "", templateFiles } = options;
  const entries = await readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = join(src, entry.name);
    const destPath = join(dest, entry.name);
    const relativeEntryPath = join(relativePath, entry.name);
    const normalizedRelPath = relativeEntryPath.replaceAll("\\", "/");

    if (isTemplateExcludedPath(normalizedRelPath)) {
      continue;
    }

    if (entry.isDirectory()) {
      await mkdir(destPath, { recursive: true });
      await copyDir({
        src: srcPath,
        dest: destPath,
        config,
        relativePath: relativeEntryPath,
        templateFiles,
      });
    } else {
      const rawBuffer = await readFile(srcPath);
      const isBinary = isBinaryFileContent(normalizedRelPath, rawBuffer);

      if (isBinary) {
        templateFiles.set(normalizedRelPath, rawBuffer);
        await writeFile(destPath, rawBuffer);
        continue;
      }

      const rawContent = rawBuffer.toString("utf-8");
      templateFiles.set(normalizedRelPath, rawContent);

      let content = asProjectGetsIt(normalizedRelPath, rawContent, []);

      if (shouldApplyTemplateInterpolation(normalizedRelPath)) {
        content = content
          .replace(/{{project-name}}/g, config.name)
          .replace(/{{description}}/g, config.description || "");
      }

      if (entry.name === ".env.example") {
        content = applyAppName(content, config.name);
        content = applyRegionalDefaults(content, config.regionalDefaults);
      }

      await writeFile(destPath, content, "utf-8");
    }
  }
}

function shouldApplyTemplateInterpolation(relativePath: string): boolean {
  const normalizedPath = relativePath.replaceAll("\\", "/");
  if (normalizedPath.startsWith("packages/cli/")) {
    return false;
  }

  return true;
}

async function installDependencies(projectDir: string) {
  const spin = spinner();
  spin.start("Installing dependencies");

  try {
    // Remove create-beztack from workspaces if it exists
    const packageJsonPath = join(projectDir, "package.json");
    const packageJson = JSON.parse(await readFile(packageJsonPath, "utf-8"));

    if (packageJson.workspaces) {
      packageJson.workspaces = packageJson.workspaces.filter(
        (ws: string) => ws !== "scripts/create-beztack",
      );

      if (packageJson.workspaces.length === 0) {
        packageJson.workspaces = undefined;
      }

      await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf-8");
    }

    await execAsync("pnpm install", { cwd: projectDir });
    spin.stop("Dependencies installed");
  } catch (error) {
    spin.stop("Failed to install dependencies");
    throw error;
  }
}

const ORIGIN_EXCLUDED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".nx",
  "dist",
  ".beztack",
  ".beztack-sandbox",
  "pnpm-lock.yaml",
  "beztack.template.json",
  "beztack-sync-report.md",
]);

async function generateOrigin(projectDir: string, templateFiles: TemplateFiles): Promise<void> {
  const files: Record<string, OriginFileEntry> = {};
  const { excludedModules = [] } = await readManifest(projectDir);
  const pending = [projectDir];

  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) continue;

    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const absPath = join(current, entry.name);
      const relPath = relative(projectDir, absPath).replaceAll("\\", "/");
      const firstSegment = relPath.split("/")[0] ?? relPath;

      if (ORIGIN_EXCLUDED_SEGMENTS.has(firstSegment) || ORIGIN_EXCLUDED_SEGMENTS.has(entry.name)) {
        continue;
      }

      if (entry.isDirectory()) {
        pending.push(absPath);
        continue;
      }

      // Only files that came from the Template: an update may delete a listed
      // file, so tool output or anything already in the folder stays out.
      const templateFile = templateFiles.get(relPath);
      if (entry.isFile() && templateFile !== undefined) {
        const content = await readFile(absPath);
        files[relPath] = {
          projectHash: hashContent(content),
          ...describeTemplateFile(
            relPath,
            typeof templateFile === "string"
              ? asProjectGetsIt(relPath, templateFile, excludedModules)
              : templateFile,
          ),
        };
      }
    }
  }

  const origin: Origin = {
    version: ORIGIN_VERSION,
    createdAt: new Date().toISOString(),
    files,
  };
  await writeOrigin(projectDir, origin);
}

async function initializeGit(projectDir: string) {
  const spin = spinner();
  spin.start("Initializing Git repository");

  try {
    await execAsync("git init", { cwd: projectDir });
    await execAsync("git add .", { cwd: projectDir });
    await commitWithFallback(projectDir);
    spin.stop("Git repository initialized");
  } catch (error) {
    spin.stop("Failed to initialize Git repository");
    process.stderr.write("  - Git initialization failed, continuing...\n");
    if (error instanceof Error) {
      process.stderr.write(`  - Error details: ${error.message}\n`);
    }
  }
}

async function commitWithFallback(projectDir: string) {
  try {
    await execAsync('git commit -m "Initial commit"', { cwd: projectDir });
  } catch (commitError) {
    // Verify if commit actually succeeded despite the error
    try {
      await execAsync("git rev-parse HEAD", { cwd: projectDir });
      // Commit succeeded, ignore the error (likely just verbose output)
    } catch {
      // Commit truly failed
      if (commitError instanceof Error) {
        process.stderr.write(`Commit error: ${commitError.message}\n`);
      }
      throw commitError;
    }
  }
}
