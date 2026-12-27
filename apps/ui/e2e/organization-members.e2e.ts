import { expect, test } from "@playwright/test";
import { adminUser, organization } from "./fixtures";
import { mockApi } from "./mock-api";

/** One member of the fixture organization has an empty name, as magic-link sign-ups do (BZ-199). */
const unnamed = organization.members[1];

for (const { language, membersTab } of [
  { language: "en", membersTab: "Members" },
  { language: "es", membersTab: "Miembros" },
]) {
  test(`(${language}) the Members tab lists a member without a name`, async ({ page }) => {
    await page.addInitScript((value: string) => {
      window.localStorage.setItem("i18nextLng", value);
      window.localStorage.setItem("home_tour_completed", "true");
    }, language);
    const crashes: Error[] = [];
    page.on("pageerror", (error) => crashes.push(error));
    const unmocked = await mockApi(page, { signedIn: true });

    await page.goto("/organizations", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: membersTab }).click();

    const row = page.getByRole("row").filter({ hasText: unnamed.user.email });
    await expect(row).toBeVisible();
    await expect(row.locator('[data-slot="avatar-fallback"]')).toHaveText("S");
    await expect(page.getByRole("row").filter({ hasText: adminUser.email })).toContainText(
      adminUser.name,
    );
    await expect(page.locator("h1")).toHaveCount(1);
    expect(crashes).toEqual([]);
    expect(unmocked).toEqual([]);
  });
}
