import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Axe rule tags for WCAG 2.2 level A and AA: the accessibility bar every audited page must clear. */
const WCAG_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

type AxeViolation = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];

function describeAxeViolations(violations: AxeViolation[]): string {
  return violations
    .map(
      (violation) =>
        `- ${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
          .map((node) => `    ${node.html}\n      ${node.failureSummary?.split("\n").join(" ")}`)
          .join("\n")}`,
    )
    .join("\n");
}

/**
 * Runs axe in the light and the dark theme. The theme lives in a class on <html> (`ThemeProvider`),
 * so swapping it re-colors the page without a reload.
 */
export async function expectNoAxeViolations(page: Page, path: string): Promise<void> {
  // Without this, axe reads colors halfway through the transition the theme swap starts.
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
  for (const mode of ["light", "dark"] as const) {
    await page.evaluate((next) => {
      const root = document.documentElement;
      root.classList.remove("light", "dark");
      root.classList.add(next);
    }, mode);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
    expect(
      violations,
      `WCAG AA violations on ${path} (${mode}):\n${describeAxeViolations(violations)}`,
    ).toEqual([]);
  }
}
