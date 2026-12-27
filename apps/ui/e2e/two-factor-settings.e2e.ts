import { expect, type Page, test } from "@playwright/test";
import { adminUser, session } from "./fixtures";
import { mockApi } from "./mock-api";

/** Turning two-factor on and off in Settings (BZ-200), with an API that remembers the change. */

const PASSWORD = "Str0ng!passphrase";
const CODE = "123456";
const WRONG_PASSWORD = "Invalid password. Please try again.";
const WRONG_CODE = "Invalid TOTP code. Please try again.";

/** Opens Settings and returns the two-factor calls the page makes, in order. */
async function openSettings(page: Page, twoFactorEnabled: boolean): Promise<string[]> {
  let enabled = twoFactorEnabled;
  const calls: string[] = [];
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
    window.localStorage.setItem("settings_tour_completed", "true");
  });
  await mockApi(page, { signedIn: true });
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({ json: { session, user: { ...adminUser, twoFactorEnabled: enabled } } }),
  );
  await page.route("**/api/auth/two-factor/*", async (route) => {
    const call = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    const body = route.request().postDataJSON() as { password?: string; code?: string };
    calls.push(call);
    if (call === "verify-totp" && body.code !== CODE) {
      await route.fulfill({ status: 401, json: { code: "INVALID_CODE", message: "Invalid code" } });
      return;
    }
    if (call !== "verify-totp" && body.password !== PASSWORD) {
      await route.fulfill({
        status: 400,
        json: { code: "INVALID_PASSWORD", message: "Invalid password" },
      });
      return;
    }
    if (call === "verify-totp") {
      enabled = true;
    } else if (call === "disable") {
      enabled = false;
    }
    await route.fulfill({
      json: {
        status: true,
        totpURI: "otpauth://totp/Beztack:ada@example.com?secret=JBSWY3DPEHPK3PXP",
        backupCodes: ["AAAAA-BBBBB", "CCCCC-DDDDD"],
      },
    });
  });
  await page.goto("/settings", { waitUntil: "networkidle" });
  return calls;
}

const twoFactorSwitch = (page: Page) => page.locator("#two-factor-switch");
const dialogPassword = (page: Page) => page.locator("#password-confirm");
const dialogCode = (page: Page) => page.locator("#totp-code-confirm");
const confirm = (page: Page) => page.getByRole("button", { name: "Confirm", exact: true }).click();

/** Goes to another page and back inside the app: a reload would hide a stale session. */
async function leaveAndReturn(page: Page) {
  await page.evaluate(() => {
    window.history.pushState({}, "", "/organizations");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(twoFactorSwitch(page)).toHaveCount(0);
  await page.goBack();
  await expect(twoFactorSwitch(page)).toBeVisible();
}

test("turning two-factor on needs the right password and the saved backup codes", async ({
  page,
}) => {
  const calls = await openSettings(page, false);
  await twoFactorSwitch(page).click();
  await dialogPassword(page).fill("wrong");
  await confirm(page);
  await expect(page.getByText(WRONG_PASSWORD)).toBeVisible();
  await expect(dialogPassword(page)).toHaveValue("");
  await expect(dialogPassword(page)).toBeFocused();

  await dialogPassword(page).fill(PASSWORD);
  await confirm(page);
  const code = page.locator("input[data-input-otp]");
  await code.pressSequentially(CODE);
  await code.press("Enter");
  await expect(page.getByText("Please save your backup codes before")).toBeVisible();
  expect(calls).toEqual(["enable", "enable"]);

  await page.locator("#backup-codes-saved").click();
  await code.press("Enter");
  await expect(twoFactorSwitch(page)).toBeChecked();
  expect(calls).toEqual(["enable", "enable", "verify-totp"]);

  await leaveAndReturn(page);
  await expect(twoFactorSwitch(page)).toBeChecked();
});

test("turning two-factor off survives a wrong code and a wrong password, and stays off", async ({
  page,
}) => {
  const calls = await openSettings(page, true);
  await twoFactorSwitch(page).click();
  await dialogPassword(page).fill("wrong");
  await dialogCode(page).pressSequentially("000000");
  await confirm(page);
  await expect(page.getByText(WRONG_CODE)).toBeVisible();
  await expect(dialogCode(page)).toHaveValue("");
  await expect(dialogCode(page)).toBeFocused();

  await dialogCode(page).pressSequentially(CODE);
  await confirm(page);
  await expect(page.getByText(WRONG_PASSWORD)).toBeVisible();
  await expect(dialogPassword(page)).toHaveValue("");
  await expect(dialogPassword(page)).toBeFocused();

  await dialogPassword(page).fill(PASSWORD);
  await confirm(page);
  await expect(twoFactorSwitch(page)).not.toBeChecked();
  expect(calls).toEqual(["verify-totp", "verify-totp", "disable", "verify-totp", "disable"]);

  await leaveAndReturn(page);
  await expect(twoFactorSwitch(page)).not.toBeChecked();
});

test("regenerating the backup codes survives a wrong password", async ({ page }) => {
  await openSettings(page, true);
  await page.getByRole("button", { name: "Regenerate Backup Codes" }).click();
  await dialogPassword(page).fill("wrong");
  await confirm(page);
  await expect(page.getByText(WRONG_PASSWORD)).toBeVisible();
  await expect(dialogPassword(page)).toHaveValue("");
  await expect(dialogPassword(page)).toBeFocused();

  await dialogPassword(page).fill(PASSWORD);
  await confirm(page);
  await expect(page.getByRole("dialog")).toContainText("AAAAA-BBBBB");
});
