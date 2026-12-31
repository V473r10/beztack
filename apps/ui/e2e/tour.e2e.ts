import { expect, type Locator, type Page, test } from "@playwright/test";
import { mockApi } from "./mock-api";

const TOOLTIP = "[data-slot=tour-tooltip]";

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("The element is not on the page");
  }
  return box;
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where the tooltip ends up: it glides there, crossing the page on its way. */
async function settledBox(tooltip: Locator): Promise<Box> {
  let last = "";
  await expect
    .poll(
      async () => {
        const previous = last;
        last = JSON.stringify(await boxOf(tooltip));
        return last === previous;
      },
      { intervals: [300], message: "the tooltip never stops moving" },
    )
    .toBe(true);
  return JSON.parse(last);
}

async function expectTooltipClearOf(page: Page, target: string): Promise<void> {
  const tooltip = page.locator(TOOLTIP);
  const box = await settledBox(tooltip);
  expect(overlaps(box, await boxOf(page.locator(target))), `the tooltip covers ${target}`).toBe(
    false,
  );
  await expect(tooltip).toBeInViewport({ ratio: 1 });
}

for (const language of ["en", "es"]) {
  for (const viewport of [null, { width: 1280, height: 800 }]) {
    test(`(${language}, ${viewport ? "desktop" : "phone"}) the Settings tour never covers what it points at`, async ({
      page,
    }) => {
      if (viewport) {
        await page.setViewportSize(viewport);
      }
      await page.addInitScript((value: string) => {
        window.localStorage.setItem("i18nextLng", value);
        window.localStorage.setItem("home_tour_completed", "true");
      }, language);
      await mockApi(page, { signedIn: true });
      await page.goto("/settings", { waitUntil: "networkidle" });

      await expectTooltipClearOf(page, "#settings-two-factor-card");
      await page.locator(TOOLTIP).getByRole("button").last().click();
      await expect(page.locator(TOOLTIP)).toContainText("2 / 2");
      await expectTooltipClearOf(page, "#two-factor-switch-step");
    });
  }
}
