# Template updates never replace a project's edits

When the Template and a Derived project both changed a file, `beztack template apply` keeps the project's content and reports a Sync conflict, whatever the Ownership strategy. A file that differs and has no entry in `.beztack/origin.json` counts as changed by both, because nothing shows which side changed it. The project settles each conflict with one of two commands: `template accept <path>` takes the Template's version, and `template keep <path>` records that the project looked at this version and kept its own, so it is not reported again until the Template changes it.

This is hard to reverse. Projects rely on an update being safe to run without reading it first, and `origin.json` and `beztack.template.json` now hold data that later versions must keep reading.

`package.json` is merged value by value, since almost every project edits it and almost every update changes it. The project's name and its own dependencies stay, the Template's changes arrive, and only a value both sides changed is a conflict. `origin.json` stores the Template's text of each `package.json` for this. `keep` settles only the values in conflict: a change that only the Template made still arrives with the next `apply`.

The optional modules a project does not have are listed in `excludedModules` in `beztack.template.json`. `create` and `init` write the list. For a project without one, the first update finds out, reports what it decided and why, and writes the list. A module with its own package is in the project when that package is. Payments has none, so it takes half of the files `create` gave the project, or half of the Template's when there is no record of that. One file is not enough, since a project can have its own at the same path. Leaving a module out only stops additions: it never removes a file or a dependency the project has. Every Template file is compared as `create` gives it to the project: without those dependencies, without Beztack's `nxCloudId`, and with `apps/api/lib/email.ts` in place of a left-out email package.

A record by 0.1.0 also lists the project's own files. Before an update replaces a file that looks untouched, the Template's Git history must show that it shipped that content at that path. The CLI downloads that history once, without file contents (about 1.5 MB). Without it, those files are conflicts, and `keep` on a folder leaves them out.

## Considered Options

- **A three-way text merge of every file.** The record only has hashes and the cached Template has no history, so the common base is not there. It can be recovered: for a project made by 0.1.0, all 569 originals were found in the Template's full history. But the Template was reformatted as a whole since then, so most merges with older projects would conflict, and a clean text merge can still be wrong code. It can be added later on top of this.
- **Writing the Template's version next to each file, as `file.ts.new`.** It leaves files to clean up, which builds and linters would also pick up. The cached Template already has every file, and the report gives the command to compare.
- **Letting `template-owned` mean "replace my edits".** The Template shipped a policy with `packages/**` as `template-owned` in 0.1.0, so existing projects have it without having chosen it.
- **Ignoring that shipped policy, which also has `apps/**` as `custom-owned`.** It stops every update to `apps/`. But nothing shows whether a project relies on it, so it is respected, and the report says how many unchanged files it holds back and which line to change. `keep` on a folder leaves those files out, because keeping them would hide the update after the policy changes.

## Consequences

- **An update can leave a project between two versions.** Files it did not change move on, and a file in conflict stays behind and may not fit them. The project must go through the conflicts before it builds.
- **The first update of a project made by 0.1.0 reports more.** Its record has no `package.json` text, so in an edited `package.json` every different value is a conflict, and so is every value only the Template has: it can be new, or one the project removed. A dependency only the project has stays, even if it came from the Template. The next update merges exactly.
- **A left-out module can be brought in, but not connected.** Taking it off the list adds its files and dependencies. The routes and imports `create` removed are the project's to add.
