import { expect, type Page, test } from "@playwright/test";
import { expectNoAxeViolations } from "./axe";
import { mockApi } from "./mock-api";

/** What the mobile layout audit cannot see on the auth pages (BZ-184): errors, focus, wide screens. */

const TWO_FACTOR_PATH = "/auth/sign-in/two-factor";

const LANGUAGES = [
  {
    language: "en",
    totp: "Authenticator app code",
    backup: "Backup code",
    totpError: "Invalid TOTP code. Please try again.",
    backupError: "Invalid backup code.",
    showPassword: "Show password",
    hidePassword: "Hide password",
  },
  {
    language: "es",
    totp: "Código de la app de autenticación",
    backup: "Código de recuperación",
    totpError: "Código TOTP inválido. Por favor, intentá de nuevo.",
    backupError: "Código de recuperación inválido.",
    showPassword: "Mostrar contraseña",
    hidePassword: "Ocultar contraseña",
  },
] as const;

async function openAuthPage(page: Page, path: string, language: string) {
  await page.addInitScript((lng) => window.localStorage.setItem("i18nextLng", lng), language);
  await mockApi(page, { signedIn: false });
  // Settled, not just loaded: a late session answer re-renders the page and drops what was typed.
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.locator("h1")).toBeVisible();
}

/** The API refuses every code, as it does for a wrong one. */
async function refuseCodes(page: Page, endpoint: string, code: string) {
  await page.route(`**/api/auth/two-factor/${endpoint}`, (route) =>
    route.fulfill({ status: 401, json: { code, message: "Raw server message" } }),
  );
}

for (const copy of LANGUAGES) {
  test.describe(`auth (${copy.language})`, () => {
    test("a wrong authenticator code marks the input and explains it right below", async ({
      page,
    }) => {
      await openAuthPage(page, TWO_FACTOR_PATH, copy.language);
      await refuseCodes(page, "verify-totp", "INVALID_CODE");
      const input = page.getByRole("textbox", { name: copy.totp, exact: true });
      await expect(input).toHaveAttribute("aria-invalid", "false");

      await input.pressSequentially("123456");
      await input.press("Enter");

      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(input).toHaveAccessibleDescription(copy.totpError);
      await expect(input).toHaveValue("");
      await expect(input).toBeFocused();
      const order = await page.evaluate(() => {
        const top = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect().top ?? Number.NaN;
        return [
          top("[data-input-otp-container]"),
          top("form [aria-live]"),
          top("form [type=submit]"),
        ];
      });
      expect(order).toEqual([...order].sort((a, b) => a - b));
      await expectNoAxeViolations(page, `${TWO_FACTOR_PATH} (wrong code)`);
    });

    test("a wrong backup code marks the input and explains it", async ({ page }) => {
      await openAuthPage(page, TWO_FACTOR_PATH, copy.language);
      await refuseCodes(page, "verify-backup-code", "INVALID_BACKUP_CODE");
      await page.getByRole("tab").nth(1).click();
      const input = page.getByRole("textbox", { name: copy.backup, exact: true });

      await input.pressSequentially("AbC12-WMWMW");
      await input.press("Enter");

      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(input).toHaveAccessibleDescription(copy.backupError);
      await expectNoAxeViolations(page, `${TWO_FACTOR_PATH} (wrong backup code)`);
    });

    test("the active slot shows focus, wherever the next character goes", async ({ page }) => {
      await openAuthPage(page, TWO_FACTOR_PATH, copy.language);
      await page.getByRole("tab").nth(1).click();
      const input = page.getByRole("textbox", { name: copy.backup, exact: true });
      await input.focus();

      for (const character of "AbC12-WMWMW") {
        const active = page.locator("[data-slot=input-otp-slot][data-active=true]");
        await expect(active).toHaveCount(1);
        await expect(active).toHaveCSS("outline-style", "solid");
        await page.keyboard.type(character);
      }
    });

    for (const path of ["/auth/sign-in", "/auth/sign-up"]) {
      test(`${path}: Tab reaches show/hide password`, async ({ page }) => {
        await openAuthPage(page, path, copy.language);
        const password = page.locator('input[type="password"]').first();
        await password.focus();

        await page.keyboard.press("Tab");
        const show = page.getByRole("button", { name: copy.showPassword }).first();
        await expect(show).toBeFocused();
        const box = await show.boundingBox();
        expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(24);

        await page.keyboard.press("Space");
        await expect(page.getByRole("button", { name: copy.hidePassword }).first()).toBeFocused();
        await expect(page.locator('input[type="password"]')).toHaveCount(0);
      });
    }

    // The brand column and its open demo panel only exist from 1024px.
    for (const path of ["/auth/sign-in", "/auth/sign-up", "/auth/magic-link", TWO_FACTOR_PATH]) {
      test(`${path} has no accessibility problems on a wide screen`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openAuthPage(page, path, copy.language);
        await expect(page.locator("section code").first()).toBeVisible();

        await expectNoAxeViolations(page, `${path} at 1280px`);
      });
    }
  });
}
