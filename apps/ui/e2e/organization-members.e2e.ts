import { expect, type Page, test } from "@playwright/test";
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

/** Opens the Members tab and returns the row of the only member who is not the signed-in owner. */
async function openMembers(page: Page, language: string, membersTab: string) {
  await page.addInitScript((value: string) => {
    window.localStorage.setItem("i18nextLng", value);
    window.localStorage.setItem("home_tour_completed", "true");
  }, language);
  const unmocked = await mockApi(page, { signedIn: true });
  await page.goto("/organizations", { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: membersTab }).click();
  const row = page.getByRole("row").filter({ hasText: unnamed.user.email });
  await expect(row).toBeVisible();
  return { row, unmocked };
}

test("an owner changes a member's role, then removes them (BZ-204)", async ({ page }) => {
  const { row, unmocked } = await openMembers(page, "en", "Members");

  await row.getByRole("button").click();
  await page.getByRole("menuitem", { name: "Make Admin" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Update Role" }).click();
  await expect(page.getByText("Member role updated successfully")).toBeVisible();
  await expect(row).toContainText("Admin");

  await row.getByRole("button").click();
  await page.getByRole("menuitem", { name: "Remove Member" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove Member" }).click();
  await expect(page.getByText("Member removed successfully")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(unmocked).toEqual([]);
});

test("removing someone who is already gone is an error, in Spanish (BZ-204)", async ({ page }) => {
  const { row, unmocked } = await openMembers(page, "es", "Miembros");
  // Another admin removes them while this page still lists them.
  await page.evaluate(
    (memberIdOrEmail) =>
      fetch("/api/auth/organization/remove-member", {
        method: "POST",
        body: JSON.stringify({ memberIdOrEmail }),
      }),
    unnamed.id,
  );

  await row.getByRole("button").click();
  await page.getByRole("menuitem", { name: "Quitar miembro" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Quitar miembro" }).click();

  await expect(page.getByText("No encontramos a ese miembro en la organización.")).toBeVisible();
  await expect(page.getByText("Miembro quitado")).toHaveCount(0);
  expect(unmocked).toEqual([]);
});
