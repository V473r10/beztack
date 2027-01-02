## Agent skills

### Issue tracker

Issues and specs live in Linear, team `BZ` (workspace `beztack`), via the Linear MCP server. Linear issues stay private to Linear; GitHub issues sync one way into Linear. Put `BZ-<n>` in branch names and PR titles. See `docs/agents/issue-tracker.md`.

### Triage labels

The repo uses the canonical triage label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as Linear labels, plus the factory loop labels `auto-merge` and `needs-human`. See `docs/agents/triage-labels.md`.

### Skills

Agent skills are not kept in this repo. They live only in Facundo's Home repo, at `/home/v473r10/Dev/Home/skills/<name>/SKILL.md` (for example `tdd`, `code-review`, `triage`, `to-spec`, `to-tickets`). Read them from there. Do not add skill copies here.

### Coding standards

Review rules live in `CODING_STANDARDS.md`. Every code review reads it, and a reviewer subagent gets its path in the brief.

### Domain docs

Single-context layout: use root `GLOSSARY.md` and root `docs/adr/` when present. See `docs/agents/domain.md`.

## Version control: one worktree per agent

The main checkout (the first entry of `git worktree list`) always stays on `main`. It is shared: switching its branch or editing its files changes the ground under every other session.

Before the first write to any tracked or new repo file, docs and config included, move to a worktree of your own on its own branch. If your session already started in one, use it. Otherwise, from the root of the main checkout:

```bash
git fetch origin main
git worktree add --no-track -b <branch> ../Beztack.worktrees/<name> origin/main
```

To continue an existing branch, fetch it and add a worktree for it instead (`git fetch origin <branch>`, then `git worktree add ../Beztack.worktrees/<name> <branch>`). A tool that creates worktrees itself, such as Claude Code in `.claude/worktrees/`, may keep its own location. Subagents that write in parallel each get their own worktree.

Reading, searching and `git pull --ff-only` on `main` are fine in the main checkout. If you find it on another branch or with uncommitted changes, leave it as it is and tell the user: that work belongs to someone.

After the PR merges, remove your worktree with `git worktree remove <path>`.

Where `git config beztack.worktreeOnly true` is set, the pre-commit hook refuses commits from the main checkout. It acts only at commit time and does not stop edits; never bypass it with `--no-verify`.

## Fresh checkout or worktree

Run `pnpm install && pnpm build:packages` before any test or typecheck: apps and packages resolve workspace packages through their gitignored `dist`, so without it tests fail to load and `tsc` reports TS6305 noise instead of real errors.

Run a package's tests with `pnpm test` from its folder: the script runs `vp test run`, the vitest that Vite+ bundles, while `npx vitest` fetches a different vitest version.

A UI test that clicks, types or submits runs in jsdom: `// @vitest-environment jsdom` with `createRoot` and `act`, as in `apps/ui/src/app/auth/magic-link/magic-link-flow.test.tsx`. Shared test helpers (`translator`, `testI18n`, `renderInLanguage`) live in `apps/ui/src/test/`.

`pnpm install` also installs the pre-commit hook (`vp staged`, which formats and lints staged files); `pnpm exec vp check --fix` does the same by hand.

Run the API's `*.db.test.ts` files with `pnpm test:db` from the root, after any change to queries, schema or routes: it starts a temporary Postgres for them. Without `TEST_DATABASE_URL`, `pnpm test` reports them as skipped.

Build every project with `pnpm build:ci`: it supplies the env values the API and UI builds need (`scripts/build.env`).

A UI change that calls a new API route adds its fixture in `apps/ui/e2e/mock-api.ts`: the mobile layout job (Playwright) answers 404 for a route without one.

## Module shape (opt-in)

Behaviour that several call sites share, and that has two real implementations, can live behind a module interface under `apps/api/server/domain/<name>/` instead of another flat file in `apps/api/server/utils/`. `apps/api/server/domain/organization-access/` is the reference implementation:

- `contract.ts`: the interface, its types and its errors. Doc comments carry the decisions the module enforces.
- `index.ts`: `export * from "./contract"` plus the one production instance. Callers import the directory, never a file inside it (enforced by `no-restricted-imports` in `vite.config.ts`, except `implementation` and tests).
- `implementation.ts`: the factory. It takes one dependencies object whose fields are all optional and fail closed when omitted, and returns the contract type. Pure rules that callers must reach without loading the production adapter may be exported from here too.
- `internal/`: anything else. Nothing outside the module directory imports from `internal/`; a caller that needs to is telling you the contract is missing a method.
- A Custom-owned file that declares what the module runs on (like `file-kinds.ts` for `domain/files/`) imports a package, never a file inside the module: `index.ts` loads `production.ts`, which loads the Custom-owned file. For Files that package is `@beztack/files`, the one place `files-sdk` is used.
- `production.ts` and `testing.ts`: the adapters at that one seam. Production wires the real database and env; testing is a hand-written in-memory world. Add a `test-database.ts` only where behaviour depends on real SQL semantics.

Tests import `./testing` or `./implementation` directly, because `index.ts` loads the production adapter (`@beztack/db`, `@/env`). Drive the module through the same interface callers use; a test that must reach past the contract to arrange its setup is evidence the contract is wrong.

**When not to use it.** Two adapters make a real seam; one makes a hypothetical one. A single exported function with one optional dependency defaulted to production is the more common right answer, and the full `contract`/`implementation`/`internal` scaffold around it is ceremony. Packages (`packages/*`) keep their package boundary as the seam and do not follow this shape. Domain language belongs in `GLOSSARY.md`, which stays a glossary with no code shape.
