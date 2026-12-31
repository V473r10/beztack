import { expect, type Page, test } from "@playwright/test";
import { type MockOptions, mockApi } from "./mock-api";
import { openThemeDialog, regenerateBackupCodes, themeButton } from "./settings-steps";

/** Settings (BZ-187): what the layout audit cannot see. */

const FIRST_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];
const APPEARANCE_MAX_HEIGHT_PX = 160;
/** The last of the list, so it is out of view until the dialog scrolls to it. */
const LAST_THEME = { name: "vercel", label: "Vercel" };

type Options = MockOptions & { language?: "en" | "es"; storedTheme?: string };

/** Opens Settings and returns the theme files the page has asked for so far. */
async function openSettings(page: Page, options: Partial<Options> = {}): Promise<string[]> {
  const { language = "en", storedTheme, ...account } = options;
  const themeFiles: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/themes/")) {
      themeFiles.push(pathname);
    }
  });
  await page.addInitScript(
    ({ language, storedTheme }) => {
      window.localStorage.setItem("i18nextLng", language);
      window.localStorage.setItem("home_tour_completed", "true");
      window.localStorage.setItem("settings_tour_completed", "true");
      // Only the first load: a reload has to find what the page itself stored.
      if (storedTheme && !window.localStorage.getItem("ui-color-theme")) {
        window.localStorage.setItem("ui-color-theme", storedTheme);
      }
    },
    { language, storedTheme },
  );
  await mockApi(page, { signedIn: true, ...account });
  await page.goto("/settings", { waitUntil: "networkidle" });
  return themeFiles;
}

const primaryColor = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary"));

const appearanceCard = (page: Page) =>
  page.locator("main [data-slot=card]").filter({ has: themeButton(page) });

for (const viewport of FIRST_VIEWPORTS) {
  for (const language of ["en", "es"] as const) {
    test(`the account comes first at ${viewport.width}px (${language})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openSettings(page, { language });

      for (const first of [
        page.locator("h1"),
        page.locator("form").filter({ has: page.locator("#username") }),
        page.locator("#two-factor-switch"),
      ]) {
        await expect(first).toBeInViewport({ ratio: 1 });
      }

      await expect(page.locator("main [data-slot=card]").last()).toContainText("Default");
      const box = await appearanceCard(page).boundingBox();
      expect(box?.height).toBeLessThanOrEqual(APPEARANCE_MAX_HEIGHT_PX);
    });
  }
}

test("the default theme downloads no theme until the dialog opens", async ({ page }) => {
  const themeFiles = await openSettings(page);
  expect(themeFiles).toEqual([]);

  await openThemeDialog(page);
  expect(new Set(themeFiles).size).toBe(40);
});

test("a stored theme is applied, named and checked, and downloads only its file", async ({
  page,
}) => {
  const themeFiles = await openSettings(page, { storedTheme: LAST_THEME.name });
  expect([...new Set(themeFiles)]).toEqual([`/themes/${LAST_THEME.name}.css`]);
  await expect(page.locator("html")).toHaveClass(/theme-vercel/);
  await expect(appearanceCard(page)).toContainText(LAST_THEME.label);

  await openThemeDialog(page);
  const current = page.getByRole("radio", { name: LAST_THEME.label });
  await expect(current).toBeChecked();
  await expect(current).toBeInViewport({ ratio: 1 });
});

test("the keyboard alone chooses a theme that survives a reload, and Default brings the brand back", async ({
  page,
}) => {
  await openSettings(page);
  const brand = await primaryColor(page);

  await themeButton(page).focus();
  await page.keyboard.press("Enter");
  const group = page.getByRole("radiogroup", { name: "Choose a theme" });
  await expect(group.getByRole("radio", { name: "Default" })).toBeFocused();
  // Radix moves the focus a moment later and chooses only if the key is still down, as a finger's is.
  await page.keyboard.press("ArrowDown", { delay: 50 });
  await expect(group.getByRole("radio").nth(1)).toBeChecked();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(() => primaryColor(page)).not.toBe(brand);
  const chosen = await primaryColor(page);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(themeButton(page)).toBeFocused();

  await page.reload({ waitUntil: "networkidle" });
  await expect.poll(() => primaryColor(page)).toBe(chosen);

  await openThemeDialog(page);
  await page.getByRole("radio", { name: "Default" }).click();
  await expect.poll(() => primaryColor(page)).toBe(brand);
});

test("new backup codes on a small phone scroll and keep the way out in view", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openSettings(page, { language: "es", twoFactorEnabled: true });
  await regenerateBackupCodes(page);

  const done = page.getByRole("button", { name: "Listo" });
  await expect(done).toBeInViewport({ ratio: 1 });
  await expect(done).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.locator("#regenerated-codes-saved").click();
  await done.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the close button of a dialog is named in Spanish", async ({ page }) => {
  await openSettings(page, { language: "es" });
  await openThemeDialog(page);

  await page.getByRole("dialog").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the elements the tour points at are visible", async ({ page }) => {
  await openSettings(page);
  await expect(page.locator("#settings-two-factor-card")).toBeVisible();
  await expect(page.locator("#two-factor-switch-step")).toBeVisible();
});

test("Enter in the name saves the profile once", async ({ page }) => {
  await openSettings(page);
  const saved: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/auth/update-user")) {
      saved.push(request.postDataJSON());
    }
  });
  const name = page.locator("#username");
  await name.fill("Ada King");
  await name.press("Enter");
  await expect(page.locator("[data-sonner-toast]")).toBeVisible();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ name: "Ada King" });
});
