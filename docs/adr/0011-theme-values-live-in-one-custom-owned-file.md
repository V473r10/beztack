# Theme values live in one Custom-owned file

A Derived project keeps its brand, while structure, components and flows arrive through Template updates. Both used to share `apps/ui/src/index.css`, so any change to the Template's theme conflicted with every Derived project's own. Theme values now live in `apps/ui/src/theme.css`: the fonts and their imports, the colors for light and dark, the radius, the shadows and the Ruled surface tokens, as plain CSS variables on `:root` and `.dark`. That file is Custom-owned, like `file-kinds.ts` (ADR 0009): Template Sync creates it when it is missing and never overwrites it. `index.css` stays with the Template and holds no brand value: it has the Tailwind setup, the mapping from tokens to utilities, the base styles, the `tile` utility, the focus ring and layout values such as `--top-strip`.

This is hard to reverse. Every Derived project depends on the path and on the token names, so moving or renaming them later means a change in each project.

## Considered Options

- **Template parameters.** They would mean about 60 values per project and a rendering step for CSS.
- **An override file on top of the Template's defaults.** It is smaller, but a Template theme change would still restyle every value a project had not overridden, and a project that overrides nothing would change completely.

## Consequences

- **New tokens need a fallback.** A Derived project does not receive tokens the Template adds later, so `index.css` must use each new one as `var(--new-token, var(--existing-token))`. `apps/ui/src/theme-tokens.test.ts` checks this in the Template, against the list of tokens `theme.css` started with. It also runs in each Derived project, where it names any token the project's own `theme.css` lacks.
- **Each Derived project must create `theme.css` before its first update.** A missing Custom-owned file is created from the Template's copy, so a project that skips this step takes the Template's look. It starts from the Template's copy, to have every token name, and puts its own values in.
- **The first update needs a CLI that knows about this file.** The list of Custom-owned files is in the CLI, not in the project, and `beztack` 0.1.0 on npm is older than it: run with that version, `apply` can replace a prepared `theme.css` with the Template's, and it reports no conflict. Until a newer version is published, run Template Sync from this repository.
- **The font packages a project imports in `theme.css` must be in its own `apps/ui/package.json`.** That file is not Custom-owned, so an update can replace it and drop the project's font package, and then the UI build fails with `Can't resolve`. Add the package back after such an update.
