import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { glob } from "glob";
import {
  type JsxElement,
  type JsxSelfClosingElement,
  Node,
  Project,
  type SourceFile,
  SyntaxKind,
} from "ts-morph";
import type { ModuleDefinition, StandIn } from "./modules.js";
import { matchesGlob } from "./template-sync/core/ownership.js";

type JsxTag = JsxElement | JsxSelfClosingElement;

const IGNORED = ["node_modules", "dist", ".next", ".nitro", ".output"].map(
  (name) => `**/${name}/**`,
);
/** Written again from the modules that are left, after the removal. */
export const GENERATED = ["apps/ui/src/routes.tsx", "apps/api/server/modules/index.ts"];
/** What `@/` stands for in each app. */
const ALIAS_ROOTS: Record<string, string> = { "apps/ui/": "apps/ui/src", "apps/api/": "apps/api" };
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const SCRIPT_EXTENSION = /\.(js|jsx|ts|tsx)$/;

/**
 * Removes the code of the apps that uses a module: its routes, the links to
 * them, the components around the app, and its entries in the configuration.
 * Throws, before it writes anything, when some use is left that it cannot remove.
 * Returns the files it wrote.
 */
export async function removeModuleCode(root: string, module: ModuleDefinition): Promise<string[]> {
  const paths = await glob("apps/**/*.{ts,tsx}", { cwd: root, ignore: IGNORED, posix: true });
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
  });
  const files = new Map<string, SourceFile>();
  for (const path of paths.sort()) {
    const isRemoved = module.fileGlobs?.some((pattern) => matchesGlob(path, pattern));
    if (!(isRemoved || GENERATED.includes(path))) {
      files.set(path, project.addSourceFileAtPath(join(root, path)));
    }
  }

  const routes = new Set<string>();
  for (const [path, file] of files) {
    removeUses(path, file, module, routes);
  }
  for (const [path, file] of files) {
    if (path.startsWith("apps/ui/src/") && !path.includes(".test.")) {
      removeLinks(file, routes);
    }
  }

  const standIn = module.standIn && (await planStandIn(root, module.standIn, files));
  const changed = [...files].filter(([, file]) => !file.isSaved()).map(([path]) => path);
  await project.save();
  if (standIn) {
    await mkdir(dirname(join(root, standIn.path)), { recursive: true });
    await writeFile(join(root, standIn.path), standIn.content);
  }
  return [...changed, ...(await removeTsconfigReferences(root, module))];
}

/**
 * What to write in place of the package: nothing when the apps do not import it,
 * or when the file is there, because people send their own email from it. Throws
 * when the file lacks something they import.
 */
async function planStandIn(
  root: string,
  standIn: StandIn,
  files: Map<string, SourceFile>,
): Promise<StandIn | undefined> {
  const imported = [...files.values()].flatMap((file) =>
    file
      .getImportDeclarations()
      .filter((declaration) => declaration.getModuleSpecifierValue() === standIn.specifier)
      .flatMap((declaration) => [
        ...(declaration.getDefaultImport() ? ["default"] : []),
        ...declaration.getNamedImports().map((name) => name.getName()),
      ]),
  );
  const path = join(root, standIn.path);
  const own = existsSync(path) ? await readFile(path, "utf8") : undefined;
  const exported = new Project({ useInMemoryFileSystem: true })
    .createSourceFile("stand-in.ts", own ?? standIn.content)
    .getExportedDeclarations();
  const missing = [...new Set(imported)].filter((name) => !exported.has(name));
  if (missing.length > 0) {
    throw new Error(
      `Cannot leave out ${standIn.replaces}: the apps import ${missing.join(", ")} from it, which ` +
        (own === undefined
          ? `the ${standIn.path} of this version of beztack lacks. Include the module, or update beztack.`
          : `your ${standIn.path} lacks. Export it there, or include the module.`),
    );
  }
  return own === undefined && imported.length > 0 ? standIn : undefined;
}

function removeUses(
  path: string,
  file: SourceFile,
  module: ModuleDefinition,
  routes: Set<string>,
): void {
  const isGone = (specifier: string) => isPartOfModule(path, specifier, module);
  const { standIn } = module;

  keepImportsTidy(file, () => {
    const names: string[] = [];
    for (const declaration of file.getImportDeclarations()) {
      const specifier = declaration.getModuleSpecifierValue();
      if (!isGone(specifier)) {
        continue;
      }
      if (specifier === standIn?.replaces && !declaration.getNamespaceImport()) {
        declaration.setModuleSpecifier(standIn.specifier);
        continue;
      }
      const whole = declaration.getDefaultImport() ?? declaration.getNamespaceImport();
      names.push(
        ...(whole ? [whole.getText()] : []),
        ...declaration
          .getNamedImports()
          .map((name) => name.getAliasNode()?.getText() ?? name.getName()),
      );
      declaration.remove();
    }
    for (const name of names) {
      while (removeOneUse(path, file, name, module, routes)) {
        // Every removal changes the file, so look again from the start.
      }
    }
    removeConfigurationEntries(file, module);
  });

  // `import()`, `typeof import()` and `export ... from`, which have no safe removal.
  file.forEachDescendant((node) => {
    if (!(Node.isStringLiteral(node) && isGone(node.getLiteralValue()))) {
      return;
    }
    const parent = node.getParent();
    const isDynamicImport =
      Node.isCallExpression(parent) &&
      parent.getExpression().getKind() === SyntaxKind.ImportKeyword;
    const isImportType = Node.isImportTypeNode(parent?.getParent());
    if (Node.isExportDeclaration(parent) || isImportType || isDynamicImport) {
      throw cannotRemove(path, node, node.getLiteralValue(), module);
    }
  });
}

function isPartOfModule(from: string, specifier: string, module: ModuleDefinition): boolean {
  if (module.npmDeps?.some((name) => specifier === name || specifier.startsWith(`${name}/`))) {
    return true;
  }
  let target: string | undefined;
  if (specifier.startsWith(".")) {
    target = posix.join(dirname(from), specifier);
  } else if (specifier.startsWith("@/")) {
    const app = Object.keys(ALIAS_ROOTS).find((prefix) => from.startsWith(prefix));
    target = app && posix.join(ALIAS_ROOTS[app] ?? "", specifier.slice(2));
  }
  const bases = target ? [target, target.replace(SCRIPT_EXTENSION, "")] : [];
  return bases.some((base) =>
    EXTENSIONS.some((extension) =>
      module.fileGlobs?.some((pattern) => matchesGlob(`${base}${extension}`, pattern)),
    ),
  );
}

/** Returns false when the file does not use the name any more. */
function removeOneUse(
  path: string,
  file: SourceFile,
  name: string,
  module: ModuleDefinition,
  routes: Set<string>,
): boolean {
  const use = file.getFirstDescendant((node) => isUseOf(node, name));
  if (!use) {
    return false;
  }

  const tag = findTag(use);
  const route = tag && findRouteOf(tag);
  if (route) {
    const url = getStringAttribute(route, "path");
    if (url) {
      routes.add(`/${url}`);
    }
    cut(file, route);
  } else if (!(tag && isJsxChild(tag))) {
    throw cannotRemove(path, use, name, module);
  } else if (Node.isJsxElement(tag)) {
    // It wraps part of the app, which stays. A guard must not go like this: it
    // would show what it protects.
    if (!module.wrappers?.includes(name)) {
      throw cannotRemove(path, use, name, module);
    }
    const children = file
      .getFullText()
      .slice(tag.getOpeningElement().getEnd(), tag.getClosingElement().getStart());
    file.replaceText([tag.getStart(), tag.getEnd()], children.trim().replaceAll("\n  ", "\n"));
  } else {
    cut(file, tag);
  }
  return true;
}

function isUseOf(node: Node, name: string): boolean {
  if (!Node.isIdentifier(node) || node.getText() !== name) {
    return false;
  }
  const parent = node.getParent();
  const isKey =
    (Node.isPropertyAccessExpression(parent) || Node.isPropertyAssignment(parent)) &&
    parent.getNameNode() === node;
  const isImport = node.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) !== undefined;
  return !(isKey || isImport || Node.isJsxAttribute(parent));
}

function findTag(name: Node): JsxTag | undefined {
  const parent = name.getParent();
  if (Node.isJsxSelfClosingElement(parent)) {
    return parent;
  }
  return Node.isJsxOpeningElement(parent)
    ? parent.getParentIfKind(SyntaxKind.JsxElement)
    : undefined;
}

function isTag(node: Node | undefined): node is JsxTag {
  return Node.isJsxElement(node) || Node.isJsxSelfClosingElement(node);
}

function isJsxChild(tag: JsxTag): boolean {
  const parent = tag.getParent();
  return Node.isJsxElement(parent) || Node.isJsxFragment(parent);
}

/** The `<Route>` that exists only to show this page, perhaps inside guards. */
function findRouteOf(tag: JsxTag): JsxTag | undefined {
  const attribute = tag.getFirstAncestor(Node.isJsxAttribute);
  const route = attribute?.getFirstAncestor(isTag);
  // One with children has the routes of other pages inside.
  const isPage = Node.isJsxSelfClosingElement(route) && getTagName(route) === "Route";
  if (!(attribute && isPage && isJsxChild(route))) {
    return undefined;
  }
  const leaves = attribute.getDescendants().filter(Node.isJsxSelfClosingElement);
  return leaves.length === 1 && leaves[0] === tag ? route : undefined;
}

function getTagName(tag: JsxTag): string {
  return (Node.isJsxElement(tag) ? tag.getOpeningElement() : tag).getTagNameNode().getText();
}

function getStringAttribute(tag: JsxTag, name: string): string | undefined {
  const attribute = (Node.isJsxElement(tag) ? tag.getOpeningElement() : tag).getAttribute(name);
  const value = Node.isJsxAttribute(attribute) ? attribute.getInitializer() : undefined;
  return Node.isStringLiteral(value) ? value.getLiteralValue() : undefined;
}

/** The navigation entries, menu items and suggestions that lead to a removed page. */
function removeLinks(file: SourceFile, routes: Set<string>): void {
  if (![...routes].some((route) => file.getFullText().includes(`"${route}"`))) {
    return;
  }
  keepImportsTidy(file, () => {
    for (;;) {
      const link = file.getFirstDescendant(
        (node) =>
          Node.isStringLiteral(node) &&
          routes.has(node.getLiteralValue()) &&
          findLinkOwner(node) !== undefined,
      );
      const owner = link && findLinkOwner(link);
      if (!owner) {
        return;
      }
      const list = owner.getParent();
      if (Node.isArrayLiteralExpression(list)) {
        list.removeElement(list.getElements().findIndex((element) => element === owner));
      } else {
        cut(file, owner);
      }
    }
  });
}

/** What to remove for this link, when it is one of the shapes that can go. */
function findLinkOwner(link: Node): Node | undefined {
  const parent = link.getParent();
  if (Node.isPropertyAssignment(parent) && ["url", "href"].includes(parent.getName())) {
    const user = parent.getParent().getParent();
    return Node.isArrayLiteralExpression(user) ? parent.getParent() : findPush(user);
  }
  if (Node.isCallExpression(parent) && parent.getExpression().getText() === "navigate") {
    const handler = parent.getParent();
    const attribute = link.getFirstAncestor(Node.isJsxAttribute);
    const tag = attribute?.getFirstAncestor(isTag);
    // Only when that is all it does: `onClick={() => navigate("/page")}`.
    const isMenuItem =
      tag &&
      Node.isArrowFunction(handler) &&
      attribute?.getNameNode().getText() === "onClick" &&
      isJsxChild(tag);
    return isMenuItem ? tag : undefined;
  }
  return undefined;
}

/** `list.push({ href })`, with the `if` around it when that is all it does. */
function findPush(call: Node | undefined): Node | undefined {
  if (!(Node.isCallExpression(call) && call.getExpression().getText().endsWith(".push"))) {
    return undefined;
  }
  const statement = call.getParentIfKind(SyntaxKind.ExpressionStatement);
  const block = statement?.getParent();
  const condition = Node.isBlock(block) ? block.getParent() : undefined;
  return Node.isBlock(block) &&
    block.getStatements().length === 1 &&
    Node.isIfStatement(condition) &&
    !condition.getElseStatement()
    ? condition
    : statement;
}

/** Lists and aliases that name the package, in the configuration of the apps. */
function removeConfigurationEntries(file: SourceFile, module: ModuleDefinition): void {
  if (!file.getBaseName().includes(".config.")) {
    return;
  }
  for (;;) {
    const entry = file.getFirstDescendant(
      (node) =>
        Node.isStringLiteral(node) &&
        module.npmDeps?.includes(node.getLiteralValue()) === true &&
        (Node.isArrayLiteralExpression(node.getParent()) ||
          Node.isPropertyAssignment(node.getParent())),
    );
    const parent = entry?.getParent();
    if (Node.isArrayLiteralExpression(parent) && Node.isExpression(entry)) {
      parent.removeElement(entry);
    } else if (Node.isPropertyAssignment(parent)) {
      parent.remove();
    } else {
      return;
    }
  }
}

/** Removes the imports that only the removed code used. */
function keepImportsTidy(file: SourceFile, edit: () => void): void {
  const text = file.getFullText();
  edit();
  if (file.getFullText() === text) {
    return;
  }

  for (const declaration of file.getImportDeclarations()) {
    const isUsed = (name: string) =>
      file.getFirstDescendant((node) => isUseOf(node, name)) !== undefined;
    const named = declaration.getNamedImports();
    const unused = named.filter(
      (entry) => !isUsed(entry.getAliasNode()?.getText() ?? entry.getName()),
    );
    const byDefault = declaration.getDefaultImport();
    const isDefaultUsed = byDefault !== undefined && isUsed(byDefault.getText());
    if (declaration.getNamespaceImport() || !(byDefault || named.length > 0)) {
      continue;
    }
    if (!isDefaultUsed && unused.length === named.length) {
      declaration.remove();
      continue;
    }
    for (const entry of unused) {
      entry.remove();
    }
    if (byDefault && !isDefaultUsed) {
      declaration.removeDefaultImport();
    }
  }
}

/** Removes a node, and its lines when nothing else is on them. */
function cut(file: SourceFile, node: Node): void {
  const [start, end] = [node.getStart(), node.getEnd()];
  const text = file.getFullText();
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nextLine = text.indexOf("\n", end);
  const lineEnd = nextLine === -1 ? text.length : nextLine + 1;
  const isAlone = !(text.slice(lineStart, start).trim() || text.slice(end, lineEnd).trim());
  file.replaceText(isAlone ? [lineStart, lineEnd] : [start, end], "");
}

async function removeTsconfigReferences(root: string, module: ModuleDefinition): Promise<string[]> {
  if (!module.packageDir) {
    return [];
  }
  const changed: string[] = [];
  const reference = new RegExp(
    `\\{\\s*"path":\\s*"[./]*${module.packageDir}(/[^"]*)?"\\s*\\}\\s*,?\\s*`,
    "g",
  );
  for (const path of await glob("{tsconfig,apps/*/tsconfig}*.json", { cwd: root })) {
    const before = await readFile(join(root, path), "utf8");
    const after = before.replace(reference, "");
    if (after !== before) {
      await writeFile(join(root, path), after.replace(/,(\s*\])/g, "$1"));
      changed.push(path);
    }
  }
  return changed;
}

function cannotRemove(path: string, node: Node, name: string, module: ModuleDefinition): Error {
  return new Error(
    `Cannot leave out the ${module.name} module: ${path}:${node.getStartLineNumber()} uses ${name}, ` +
      "and this version of beztack does not know how to remove that. " +
      "Include the module, or update beztack.",
  );
}
