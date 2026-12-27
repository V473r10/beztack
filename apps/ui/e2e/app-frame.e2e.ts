import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAxeViolations } from "./axe";
import { organization } from "./fixtures";
import { mockApi } from "./mock-api";

/** The app frame (BZ-183): sidebar, user menu, command palette and the Admin tier override banner. */

const LANGUAGES = [
  { language: "en", groups: ["Organization", "Platform"] },
  { language: "es", groups: ["Organización", "Plataforma"] },
] as const;

/** Every sidebar page that renders inside the frame; AI, OCR and Pricing have no sidebar. */
const FRAME_PAGES = [
  "/",
  "/organizations",
  "/billing",
  "/settings",
  "/admin",
  "/admin/users",
  "/admin/analytics",
  "/admin/plans",
  "/admin/plan-changes",
];

/** Long enough for a Membership status request that did not wait to be answered first. */
const SLOW_ORGANIZATION_MS = 300;

async function openPage(page: Page, path: string, language: string, tierOverride = false) {
  await page.addInitScript((lng) => {
    window.localStorage.setItem("i18nextLng", lng);
    window.localStorage.setItem("home_tour_completed", "true");
    window.localStorage.setItem("settings_tour_completed", "true");
  }, language);
  await mockApi(page, { signedIn: true, tierOverride });
  await gotoSettled(page, path);
  await expect(page.locator("h1")).toBeVisible();
}

/**
 * Opens `path` and waits for its requests: Membership status is asked again once the active
 * Organization is known, which unmounts the banner and gated pages for a moment, and an element read
 * right then has no size.
 */
async function gotoSettled(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
}

function overrideBanner(page: Page): Locator {
  return page.locator("[data-slot=admin-tier-override-banner]");
}

/** Where `locator` starts and ends in the window, in CSS pixels. */
function edges(locator: Locator): Promise<{ top: number; bottom: number }> {
  return locator.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return { top, bottom };
  });
}

async function openSidebar(page: Page): Promise<Locator> {
  await page.locator("[data-slot=sidebar-trigger]").click();
  const sidebar = page.locator("[data-slot=sidebar][data-mobile=true]");
  await expect(sidebar.locator("[data-slot=sidebar-footer]")).toBeVisible();
  // Positions read while it slides in would be off.
  await sidebar.evaluate((sheet) =>
    Promise.all(sheet.getAnimations().map((animation) => animation.finished)),
  );
  return sidebar;
}

/**
 * How many pixels of the focused element's ring its scrolling or clipping ancestors cut off. The
 * element is the one that draws the outline: the focused one, or the wrapper that shows it.
 */
function clippedRingPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const focused = document.activeElement;
    const drawer = [focused, focused?.parentElement].find(
      (element) => element && getComputedStyle(element).outlineStyle === "solid",
    );
    if (!drawer) {
      throw new Error("nothing draws a focus ring");
    }
    const style = getComputedStyle(drawer);
    const reach = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
    const box = drawer.getBoundingClientRect();
    let clipped = 0;
    for (let parent = drawer.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflow !== "visible") {
        const clip = parent.getBoundingClientRect();
        clipped = Math.max(
          clipped,
          clip.left - (box.left - reach),
          clip.top - (box.top - reach),
          box.right + reach - clip.right,
          box.bottom + reach - clip.bottom,
        );
      }
    }
    return Math.round(clipped);
  });
}

for (const { language, groups } of LANGUAGES) {
  test.describe(`app frame (${language})`, () => {
    for (const path of FRAME_PAGES) {
      test(`${path} has one <h1> and is the one page the sidebar marks`, async ({ page }) => {
        await openPage(page, path, language);
        await expect(page.locator("h1")).toHaveCount(1);
        const sidebar = await openSidebar(page);

        const current = sidebar.locator("[aria-current=page]");
        await expect(current).toHaveCount(1);
        await expect(current).toHaveAttribute("href", path);
      });
    }

    test("the open sidebar names its groups and passes axe", async ({ page }) => {
      await openPage(page, "/admin/users", language);
      const sidebar = await openSidebar(page);

      await expect(sidebar.locator("[data-slot=sidebar-group-label]")).toHaveText([...groups]);
      await expect(sidebar.locator("[data-slot=sidebar-group][title]")).toHaveCount(0);
      await expectNoAxeViolations(page, "the sidebar");
    });

    test("the override banner passes axe", async ({ page }) => {
      await openPage(page, "/", language, true);
      await expect(overrideBanner(page)).toContainText("Ultimate");
      await expectNoAxeViolations(page, "the override banner");
    });
  });
}

for (const { language } of LANGUAGES) {
  test(`phone: the override banner sits above the header, menu within reach (${language})`, async ({
    page,
  }) => {
    await openPage(page, "/admin/users", language, true);
    const banner = await edges(overrideBanner(page));
    const header = await edges(page.locator("[data-slot=sidebar-inset] > header"));
    expect(banner.top).toBe(0);
    expect(header.top).toBeGreaterThanOrEqual(banner.bottom);

    const sidebar = await openSidebar(page);
    await expect(sidebar.locator("[aria-current=page]")).toBeVisible();
  });

  test(`desktop: the frame starts below the pinned override banner (${language})`, async ({
    page,
  }) => {
    for (const width of [768, 1280]) {
      await page.setViewportSize({ width, height: 600 });
      await openPage(page, "/admin/users", language, true);
      const banner = overrideBanner(page);
      const { bottom } = await edges(banner);
      const sidebar = await edges(page.locator("[data-slot=sidebar-container]"));
      const header = await edges(page.locator("[data-slot=sidebar-inset] > header"));
      expect(sidebar, `sidebar at ${width}px`).toEqual({ top: bottom, bottom: 600 });
      expect(header.top, `header at ${width}px`).toBeGreaterThanOrEqual(bottom);
      const cutText = await banner.locator("p").evaluate((p) => p.scrollHeight - p.clientHeight);
      expect(cutText, `banner text cut at ${width}px`).toBeLessThanOrEqual(0);
      await page.locator("[data-slot=sidebar-trigger]").click();
      await expect(page.locator("[data-slot=sidebar][data-state=collapsed]")).toBeAttached();
      // The page behind the next width starts from the default, open sidebar.
      await page.locator("[data-slot=sidebar-trigger]").click();
    }
  });
}

test("desktop: a long Organization name is truncated, not the banner sentence (es)", async ({
  page,
}) => {
  const name = "COOPERATIVA DE TRABAJO Y SERVICIOS PROFESIONALES DEL LITORAL SA";
  const named = { ...organization, name };
  await page.setViewportSize({ width: 768, height: 600 });
  await page.addInitScript(() => window.localStorage.setItem("i18nextLng", "es"));
  await page.addInitScript(() => window.localStorage.setItem("home_tour_completed", "true"));
  await mockApi(page, { signedIn: true, tierOverride: true });
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({ json: named }),
  );
  await page.route("**/api/auth/organization/list", (route) => route.fulfill({ json: [named] }));
  await gotoSettled(page, "/");

  const banner = overrideBanner(page);
  await expect(banner).toContainText(name);
  const cutText = await banner.locator("p").evaluate((p) => p.scrollHeight - p.clientHeight);
  expect(cutText, "banner text cut").toBeLessThanOrEqual(0);
  const organizationName = banner.getByTitle(name);
  await expect(organizationName).toHaveText(name);
  const isTruncated = await organizationName.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(isTruncated, "name truncated").toBe(true);
});

test("desktop: the tour highlights the Settings item on a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.addInitScript(() => window.localStorage.setItem("i18nextLng", "en"));
  await mockApi(page, { signedIn: true, tierOverride: true });
  await gotoSettled(page, "/");
  await page.getByRole("button", { name: "Start Tour" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("button", { name: "Finish" })).toBeVisible();

  const item = page.locator("#settings-button");
  await expect(item).toBeInViewport({ ratio: 1 });
  const target = await edges(item);
  await expect
    .poll(() => edges(page.locator("div.border-muted-foreground.border-2")))
    .toEqual(target);
});

test("a load asks for Membership status once and never removes the banner or the page", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname === "/api/membership/status") {
      asked.push(search);
    }
  });
  await page.addInitScript(() => {
    const removed: string[] = [];
    Object.assign(window, { removed });
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.removedNodes])) {
        for (const selector of ["[data-slot=admin-tier-override-banner]", "h1"]) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
            removed.push(selector);
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await mockApi(page, { signedIn: true, tierOverride: true });
  // The active Organization answers only after the rest of the page had its chance to load.
  await page.route("**/api/auth/organization/get-full-organization*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_ORGANIZATION_MS));
    await route.fallback();
  });

  await gotoSettled(page, "/admin/users");

  await expect(overrideBanner(page)).toBeVisible();
  await expect(page.locator("h1")).toBeVisible();
  const removed = await page.evaluate(() => Reflect.get(window, "removed"));
  expect({ asked, removed }).toEqual({
    asked: [`?organizationId=${organization.id}`],
    removed: [],
  });
});

test("the focus ring is whole on every sidebar item and user menu item", async ({ page }) => {
  await openPage(page, "/billing", "en");
  const sidebar = await openSidebar(page);
  const stops = await sidebar.locator("a[href], button").count();
  for (let stop = 0; stop < stops; stop += 1) {
    await page.keyboard.press("Tab");
    expect(await clippedRingPixels(page), `sidebar stop ${stop}`).toBeLessThanOrEqual(0);
  }

  await sidebar.locator("[data-slot=sidebar-footer] button").focus();
  await page.keyboard.press("Enter");
  const items = page.locator("[data-slot=dropdown-menu-content] [role=menuitem]");
  await expect(items.first()).toBeFocused();
  await expectNoAxeViolations(page, "the user menu");
  for (let item = 0; item < (await items.count()); item += 1) {
    await expect(items.nth(item)).toBeFocused();
    expect(await clippedRingPixels(page), `menu item ${item}`).toBeLessThanOrEqual(0);
    await page.keyboard.press("ArrowDown");
  }
});

test("the focus ring is whole in the command palette", async ({ page }) => {
  await openPage(page, "/", "en");
  await page.keyboard.press("Control+k");
  await expect(page.locator("[data-slot=command-input]")).toBeFocused();
  expect(await clippedRingPixels(page), "search field").toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page, "the command palette");

  await page.keyboard.press("Tab");
  expect(await clippedRingPixels(page), "close button").toBeLessThanOrEqual(0);
});
