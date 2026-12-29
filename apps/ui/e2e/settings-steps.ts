import { expect, type Page } from "@playwright/test";

/** Ways to reach the states of `/settings` that have no URL, in either language. */

const PASSWORD = "Str0ng!passphrase";
const THEME_COUNT = 41;

export const themeButton = (page: Page) =>
  page.getByRole("button", { name: /^(Change theme|Cambiar tema)$/ });

async function submitPassword(page: Page): Promise<void> {
  const password = page.locator("#password-confirm");
  await password.fill(PASSWORD);
  await password.press("Enter");
}

export async function openTwoFactorDialog(page: Page): Promise<void> {
  await page.locator("#two-factor-switch").click();
  await expect(page.locator("#password-confirm")).toBeVisible();
}

export async function startTwoFactorSetup(page: Page): Promise<void> {
  await openTwoFactorDialog(page);
  await submitPassword(page);
  await expect(page.locator("#backup-codes-saved")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

export async function openRegenerateDialog(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^(Regenerate|Regenerar) / }).click();
  await expect(page.locator("#password-confirm")).toBeVisible();
}

export async function regenerateBackupCodes(page: Page): Promise<void> {
  await openRegenerateDialog(page);
  await submitPassword(page);
  await expect(page.locator("#regenerated-codes-saved")).toBeVisible();
  await expect(page.locator("#password-confirm")).toHaveCount(0);
}

export async function openThemeDialog(page: Page): Promise<void> {
  await themeButton(page).click();
  await expect(page.getByRole("radio")).toHaveCount(THEME_COUNT);
}
