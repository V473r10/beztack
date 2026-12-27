import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `theme.css` is Custom-owned and `index.css` is Template-owned (docs/adr/0011). A project's
 * `theme.css` never receives Template updates, so `index.css` may hold no brand value, and may use
 * a token only if this project defines it or the `var()` has a fallback.
 */
const COMMENT = /\/\*[\s\S]*?\*\//g;
const ROOT_BLOCK = /:root\s*(?:,[^{}]*)?\{([^}]*)\}/g;
const DECLARATION = /(--[\w-]+)\s*:\s*([^;]+);/g;
const VAR_WITHOUT_FALLBACK = /var\(\s*(--[\w-]+)\s*\)/g;
const LITERAL_COLOR = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi;
const LITERAL_FONT = /@font-face|font-family:(?!\s*var\()[^;]+|fontsource|fonts\.googleapis/g;

/** Values `index.css` sets itself because they are layout, not brand. */
const LAYOUT_TOKENS = ["--top-strip"];

/**
 * The tokens `theme.css` had when it became Custom-owned, without their `--`. Every Derived project
 * has these. Do not add to this list: a project does not receive a newer token, so `index.css` uses
 * it with a fallback.
 */
const FIRST_TOKENS = `
  font-sans font-display font-mono font-serif celeste navy navy-2 sun line radius background
  foreground card card-foreground popover popover-foreground primary primary-foreground
  secondary secondary-foreground muted muted-foreground accent accent-foreground destructive
  destructive-foreground border input ring chart-1 chart-2 chart-3 chart-4 chart-5 sidebar
  sidebar-foreground sidebar-primary sidebar-primary-foreground sidebar-accent
  sidebar-accent-foreground sidebar-border sidebar-ring rule emphasis tile tile-foreground
  focus-outer focus-inner shadow-2xs shadow-xs shadow-sm shadow shadow-md shadow-lg shadow-xl
  shadow-2xl
`
  .trim()
  .split(/\s+/)
  .map((name) => `--${name}`);

function readCss(file: string): string {
  return readFileSync(path.resolve(import.meta.dirname, file), "utf8").replace(COMMENT, "");
}

function literalBrandValues(css: string): string[] {
  const tokens = [...css.matchAll(DECLARATION)]
    .filter(([, name, value]) => !value.includes("var(") && !LAYOUT_TOKENS.includes(name))
    .map(([declaration]) => declaration);
  return [...tokens, ...(css.match(LITERAL_COLOR) ?? []), ...(css.match(LITERAL_FONT) ?? [])];
}

/** Only `:root` counts: `@theme` and the `tile` utility also set these names, from the tokens. */
function rootTokens(css: string): string[] {
  return [...css.matchAll(ROOT_BLOCK)].flatMap(([, body]) =>
    // The last declaration of a block may leave out its semicolon.
    [...`${body};`.matchAll(DECLARATION)].map(([, name]) => name),
  );
}

function missingTokens(indexCss: string, themeCss: string): string[] {
  const defined = new Set([...rootTokens(indexCss), ...rootTokens(themeCss)]);
  const used = [...indexCss.matchAll(VAR_WITHOUT_FALLBACK)].map(([, name]) => name);
  return [...new Set(used)].filter((name) => !defined.has(name));
}

describe("index.css and theme.css", () => {
  const indexCss = readCss("index.css");
  const themeCss = readCss("theme.css");

  it("imports theme.css before everything else", () => {
    expect(indexCss.trimStart()).toMatch(/^@import "\.\/theme\.css";/);
  });

  it("keeps brand values out of index.css", () => {
    expect(literalBrandValues(indexCss)).toEqual([]);
  });

  it("defines in theme.css every token index.css uses without a fallback", () => {
    expect(missingTokens(indexCss, themeCss)).toEqual([]);
  });

  it("gives a fallback to every token added after theme.css became Custom-owned", () => {
    const everyProject = `:root { ${FIRST_TOKENS.map((name) => `${name}: 0;`).join(" ")} }`;

    expect(missingTokens(indexCss, everyProject)).toEqual([]);
  });

  it.each([
    ":root { --brand: tomato; }",
    "a { color: #0b2545; }",
    "a { box-shadow: 0 0 1px rgb(0 0 0 / 0.2); }",
    'h1 { font-family: "Archivo", sans-serif; }',
  ])("reports a brand value: %s", (css) => {
    expect(literalBrandValues(css)).not.toEqual([]);
  });

  it("reports a missing token, unless it has a fallback", () => {
    const theme = ":root { --primary: red; } .dark { --dark-only: red; }";

    expect(missingTokens("@theme inline { --color-new: var(--new); }", theme)).toEqual(["--new"]);
    expect(missingTokens("@theme inline { --font-sans: var(--font-sans); }", theme)).toEqual([
      "--font-sans",
    ]);
    expect(missingTokens("a { color: var(--dark-only); }", theme)).toEqual(["--dark-only"]);
    expect(missingTokens("a { color: var(--new, var(--primary)); }", theme)).toEqual([]);
    expect(missingTokens("a { color: var(--new, var(--gone)); }", theme)).toEqual(["--gone"]);
    expect(missingTokens("a { color: var(--last); }", ":root { --last: red }")).toEqual([]);
  });
});
