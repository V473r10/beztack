import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { auditLayout, describeViolations } from "./layout-audit";
import { mockApi } from "./mock-api";

/** Where the UI remembers an explicit language choice (`LANGUAGE_STORAGE_KEY` in `create-i18n.ts`). */
const LANGUAGE_STORAGE_KEY = "i18nextLng";
const SETTLE_TIMEOUT_MS = 15_000;

/** First-run state of a returning visitor: the onboarding tours would otherwise cover the page. */
const RETURNING_VISITOR_STORAGE = {
  home_tour_completed: "true",
  settings_tour_completed: "true",
};

const LANGUAGES = ["en", "es"] as const;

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
async function expectNoAxeViolations(page: Page, path: string): Promise<void> {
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

type AuditedRoute = {
  name: string;
  path: string;
  /** Auth pages are for visitors; every other page is audited as a signed-in App admin. */
  signedIn: boolean;
  /** Gets the page to the state under audit once it has loaded, for screens with no URL of their own. */
  reach?: (page: Page) => Promise<void>;
};

/** "Check your email" replaces the magic link form once a link is sent. */
async function requestMagicLink(page: Page): Promise<void> {
  const email = page.locator('input[type="email"]');
  await email.fill("ada@example.com");
  await email.press("Enter");
  await expect(email).toHaveCount(0);
}

const ROUTES: AuditedRoute[] = [
  { name: "sign-in", path: "/auth/sign-in", signedIn: false },
  { name: "sign-up", path: "/auth/sign-up", signedIn: false },
  { name: "magic-link", path: "/auth/magic-link", signedIn: false },
  {
    name: "magic-link sent",
    path: "/auth/magic-link",
    signedIn: false,
    reach: requestMagicLink,
  },
  {
    name: "magic-link error",
    path: "/auth/magic-link?error=TWO_FACTOR_REQUIRED",
    signedIn: false,
  },
  {
    name: "magic-link error, new link",
    path: "/auth/magic-link?error=INVALID_TOKEN",
    signedIn: false,
  },
  { name: "home", path: "/", signedIn: true },
  { name: "pricing", path: "/pricing", signedIn: true },
  { name: "billing", path: "/billing", signedIn: true },
  { name: "organizations", path: "/organizations", signedIn: true },
  { name: "admin", path: "/admin", signedIn: true },
  { name: "admin/users", path: "/admin/users", signedIn: true },
  { name: "admin/plans", path: "/admin/plans", signedIn: true },
  { name: "admin/plan-changes", path: "/admin/plan-changes", signedIn: true },
];

/** Top-level groups of `en.json`: a visible `group.something` is a key that never got translated. */
const keyNamespaces = Object.keys(
  JSON.parse(readFileSync(new URL("../src/lib/i18n/locales/en.json", import.meta.url), "utf8")),
);

for (const language of LANGUAGES) {
  test.describe(`mobile layout (${language})`, () => {
    for (const route of ROUTES) {
      test(`${route.name} has no layout or accessibility problems`, async ({ page }) => {
        await page.addInitScript(
          (entries: Record<string, string>) => {
            for (const [key, value] of Object.entries(entries)) {
              window.localStorage.setItem(key, value);
            }
          },
          { ...RETURNING_VISITOR_STORAGE, [LANGUAGE_STORAGE_KEY]: language },
        );
        const unmocked = await mockApi(page, { signedIn: route.signedIn });

        await page.goto(route.path);
        await page.waitForLoadState("networkidle");
        // Wait out the route guards and loading spinners before looking at the page.
        await expect(page.locator(".animate-spin, [aria-label='Loading']")).toHaveCount(0, {
          timeout: SETTLE_TIMEOUT_MS,
        });
        await route.reach?.(page);

        // A redirect means the page under audit is not the one asked for (for example a guard bounced us).
        const { pathname, search } = new URL(page.url());
        expect(`${pathname}${search}`, "route was redirected").toBe(route.path);
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        // An open dialog covers the page, so the audit would pass without looking at it.
        await expect(
          page.locator("[role=dialog], [role=alertdialog]"),
          "a dialog covers the page",
        ).toHaveCount(0);

        const violations = await auditLayout(page, keyNamespaces);
        expect(
          violations,
          `layout problems on ${route.path}:\n${describeViolations(violations)}`,
        ).toEqual([]);
        await expectNoAxeViolations(page, route.path);
        expect(unmocked, "API requests with no fixture in e2e/mock-api.ts").toEqual([]);
      });
    }
  });
}
