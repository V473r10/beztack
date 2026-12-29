import { expect, type Page, test } from "@playwright/test";
import { type MockOptions, mockApi } from "./mock-api";

/** What the layout audit cannot see on `/pricing` (BZ-185): the pinned bar, and a retry. */

async function openPricing(page: Page, options: MockOptions): Promise<void> {
  await page.addInitScript(() => window.localStorage.setItem("i18nextLng", "en"));
  await mockApi(page, options);
  await page.goto("/pricing", { waitUntil: "networkidle" });
}

async function scrollToEnd(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
}

const bar = (page: Page) => page.getByRole("banner").filter({ has: page.getByRole("navigation") });

test("the bar stays at the top while scrolling", async ({ page }) => {
  await openPricing(page, { signedIn: false });

  await scrollToEnd(page);

  await expect(bar(page)).toBeInViewport({ ratio: 1 });
  expect((await bar(page).boundingBox())?.y).toBe(0);
});

test("the bar stays below the Admin tier override banner", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPricing(page, { signedIn: true, tierOverride: true });
  const strip = page.locator("[data-slot=admin-tier-override-banner]");
  await expect(strip).toBeVisible();

  await scrollToEnd(page);

  const stripBox = await strip.boundingBox();
  expect(stripBox?.y).toBe(0);
  expect((await bar(page).boundingBox())?.y).toBe(stripBox?.height);
});

test("says that the plans did not load, and loads them on retry", async ({ page }) => {
  let productsFail = true;
  await openPricing(page, { signedIn: false, productsFail: () => productsFail });
  const error = page.getByRole("alert").filter({ hasText: "We couldn't load the plans" });
  await expect(error).toBeVisible();

  productsFail = false;
  await error.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByRole("heading", { name: "Ultimate" })).toBeVisible();
  await expect(error).toHaveCount(0);
});
