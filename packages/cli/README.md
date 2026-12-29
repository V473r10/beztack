# beztack

CLI to create and configure Beztack monorepo projects.

## Features

- 🚀 **Project scaffolding**: Create new Beztack projects from template
- 🎯 **Optional modules**: Select only the modules you need
- 🖥️ **Interactive UI**: Beautiful CLI interface with `@clack/prompts`
- 🧹 **Auto cleanup**: Removes unused dependencies, files, and code
- 🔄 **Codemods**: Removes the routes, links and references of the modules you leave out
- 📦 **Smart install**: Single `pnpm install` at the end

## Usage

### Create a new project

```bash
# Using pnpm create (recommended)
pnpm create beztack

# Or directly with the CLI
pnpm dlx beztack create

# Non-interactive mode (CI/scripts)
pnpm dlx beztack create --yes --name my-app --currency USD --locale en-US --no-install --no-git --no-init

# Use a local template source (useful for offline tests)
pnpm dlx beztack create --yes --name my-app --currency USD --locale en-US --template-source ../beztack
```

`create` asks for the project's default currency (ISO 4217, e.g. `USD`) and
locale (BCP 47, e.g. `en-US`) and writes them to every `.env.example` as
`DEFAULT_CURRENCY` / `DEFAULT_LOCALE` (API) and `VITE_DEFAULT_CURRENCY` /
`VITE_DEFAULT_LOCALE` (UI). Beztack has no built-in default: the apps refuse to
start without them, and non-interactive mode requires `--currency` and
`--locale`. A price or Payment that carries its own currency always keeps it.

`create` uses the Template at the tag of its own version (`v0.2.0` for `beztack` 0.2.0), because each
version knows how to take the modules out of that one. `--template-ref <tag-or-branch>` chooses
another, such as `main`. A custom `--template-source` is used as it is.

It refuses a folder that has files. If it stops midway it says so: delete that folder and run it again.

### Configure modules in existing project

```bash
pnpm dlx beztack init
```

### Show help

```bash
pnpm dlx beztack help
```

### Template sync

```bash
pnpm dlx beztack template status
pnpm dlx beztack template plan --to 1.2.0
pnpm dlx beztack template apply --dry-run
pnpm dlx beztack template rollback --snapshot <id>
pnpm dlx beztack template inspect --port 3434
```

`apps/api/file-kinds.ts` and `apps/ui/src/theme.css` belong to your project: `apply`
creates each one when it is missing and never overwrites it. This needs `beztack` 0.2.0 or
later; 0.1.0 can overwrite them without reporting a conflict.

`apply` never replaces your edits. What it does with each file:

| You changed it   | The Template changed it | Result                                              |
| ---------------- | ----------------------- | --------------------------------------------------- |
| No               | Yes                     | Updated, or deleted if the Template removed it      |
| Yes              | No                      | Yours stays                                         |
| Yes              | Yes                     | Yours stays, and it is reported as a conflict       |
| Not known        | It differs              | Yours stays, and it is reported as a conflict       |
| Only you have it |                         | Yours stays, listed in the report. 0.1.0 deletes it |

"Not known" is a file `.beztack/origin.json` does not list. A project without that file gets one on
its first `apply`.

Settle conflicts by file or folder, after reading `beztack-sync-report.md`:

```bash
pnpm dlx beztack template accept apps/ui/src/app.tsx   # take the Template's version
pnpm dlx beztack template keep apps/ui/src             # keep yours until the Template changes it again
```

`keep` on a folder leaves out files you did not change that `custom-owned` holds back.
`accept` takes a snapshot first, as `apply` does. It leaves out `custom-owned` files unless you name
each one.

`package.json` files are merged value by value: your name and your own dependencies stay, the
Template's changes arrive, and only values both of you changed are conflicts. Run `pnpm install`
after it.

Modules you left out at `create` are not added back, and no dependency you have is removed. They are listed in `excludedModules` in
`beztack.template.json`. To bring one in, take it off that list and apply again.

`rollback` removes only files that `apply` added and you did not change. It keeps and lists what you
created since, and exits with an error if it could not restore a file.

Template cache flags:

- `--refresh`: force refresh of local template cache
- `--offline`: use local template cache only
- `--host <host>`: host for `template inspect` local server
- `--port <port>`: port for `template inspect` local server

`pnpm-lock.yaml` is never compared or changed.

## Commands

| Command    | Description                                                          |
| ---------- | -------------------------------------------------------------------- |
| `create`   | Create a new Beztack project (default)                               |
| `init`     | Configure modules in an existing project                             |
| `template` | Run template status/plan/apply/accept/keep/rollback/inspect commands |
| `help`     | Show help message                                                    |

### `create` non-interactive flags

| Flag                              | Description                                                       |
| --------------------------------- | ----------------------------------------------------------------- |
| `--yes`                           | Enables non-interactive mode and uses defaults for missing values |
| `--non-interactive`               | Enables non-interactive mode                                      |
| `--name <project-name>`           | Sets project name                                                 |
| `--description <text>`            | Sets project description                                          |
| `--git` / `--no-git`              | Enable/disable git initialization                                 |
| `--install` / `--no-install`      | Enable/disable dependency installation                            |
| `--init` / `--no-init`            | Enable/disable module configuration                               |
| `--template-source <path-or-url>` | Clone template from a custom git source                           |

## Available Modules

| Module       | Required | Description                                     |
| ------------ | -------- | ----------------------------------------------- |
| **auth**     | ✅       | Authentication with Better Auth                 |
| **payments** | ❌       | Payment processing (Polar or Mercado Pago)      |
| **email**    | ❌       | Email sending with Resend and React Email       |
| **ai**       | ❌       | AI integration with Vercel AI SDK               |
| **ocr**      | ❌       | Optical Character Recognition with Tesseract.js |
| **state**    | ❌       | URL state management with nuqs                  |

Two of them leave something behind, because the core of the app needs it:

- Without **payments**, the billing pages, checkout, plan changes and webhooks go. Membership stays,
  because it decides who can do what, and so do the payment packages it reads and the App admin's
  plan screens. `pnpm dev` starts without the credentials of a payment provider; a build and a
  production server still ask for them.
- Without **email**, `apps/api/lib/email.ts` takes its place: it sends nothing and logs that it did
  not, so magic links and invitations do not arrive until you send them from there. The file is
  yours: neither `init` nor `template apply` writes it again. `pnpm dev` starts
  without the `RESEND_*` variables; a build and a production server still ask for them.

The Template's tests of the sidebar and other shared screens expect every module.

## How it works

### `beztack create`

1. Prompts for project name and configuration
2. Clones the Beztack template repository
3. Customizes project files with your settings
4. Installs dependencies
5. Runs `beztack init` to configure modules
6. Initializes Git repository (optional)

### `beztack init`

1. Shows interactive module selector
2. Removes unselected modules:
   - Deletes package directories
   - Cleans dependencies from package.json
   - Removes related files
   - Removes the code that uses them, first of all. It stops, before deleting the module, at a use it
     cannot remove
3. Regenerates entrypoints (routes, API modules)
4. Runs `pnpm install` once

## Manual testing sandbox

For manual CLI/template-sync validation in this repository, use
`.beztack-sandbox/`.

This directory is excluded from git and from template-sync diff/snapshot
scans to avoid polluting update plans.

## Development

```bash
# Build
pnpm build

# Watch mode
pnpm dev

# Type check
pnpm typecheck
```

## Project Structure

```
src/
├── cli.ts                    # CLI entry point with commands
├── create.ts                 # Project creation logic
├── index.ts                  # Public exports
├── modules.ts                # Module definitions
├── init-project.ts           # Module initialization logic
├── remove-module.ts          # Module removal logic
├── remove-module-code.ts     # Removes the code that uses a module
├── email-stand-in.ts         # What replaces the email module
├── generate-entrypoints.ts   # Entrypoint file generation
└── utils/
    ├── workspace.ts          # Workspace utilities
    ├── remove-deps.ts        # Dependency cleanup
    └── get-nx-project-roots.ts # Nx project detection
```

## Adding a New Module

1. Add definition in `src/modules.ts`:

```typescript
{
  name: "my-module",
  label: "My Module",
  description: "Short description",
  required: false,
  packageDir: "packages/my-module",
  npmDeps: ["@beztack/my-module"],
  nxProjects: ["api", "ui"],
  hasApiModule: true,
  hasUiFeature: true,
  fileGlobs: [
    "apps/api/server/modules/my-module/**/*",
    "apps/ui/src/features/my-module/**/*",
  ],
}
```

2. Use it from the apps in ways the CLI can undo: a page in a `<Route>`, a component around
   others, an entry in the sidebar. `src/remove-module-code.ts` removes those, and stops at any
   other use. A component that wraps others must be named in `wrappers`, because taking off a guard
   would show what it protects. `src/remove-module.test.ts` removes every module from the Template in this repository,
   so it fails when a new use cannot be undone.

3. Create module files:
   - `apps/api/server/modules/my-module/index.ts`
   - `apps/ui/src/features/my-module/routes.tsx`

## License

MIT
