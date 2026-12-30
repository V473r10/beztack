import { expect, type Page, test } from "@playwright/test";
import { adminUser, organization, sentInvitations } from "./fixtures";
import { mockApi } from "./mock-api";
import { openInvitationsTab } from "./organization-steps";

/** One member of the fixture organization has an empty name, as magic-link sign-ups do (BZ-199). */
const unnamed = organization.members[1];
const [pendingInvitation] = sentInvitations;

/** Below 768px members and invitations are list items; from there up, table rows. */
const listItem = (page: Page, text: string) =>
  page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: text });

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "the page scrolls sideways").toBeLessThanOrEqual(0);
}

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

    const row = listItem(page, unnamed.user.email);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-slot="avatar-fallback"]')).toHaveText("S");
    await expect(listItem(page, adminUser.email)).toContainText(adminUser.name);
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
  const row = listItem(page, unnamed.user.email);
  await expect(row).toBeVisible();
  // Without a name, the menu is named after the email.
  const prefix = language === "es" ? "Acciones para" : "Actions for";
  const menu = row.getByRole("button", { name: `${prefix} ${unnamed.user.email}` });
  return { row, menu, unmocked };
}

test("an owner changes a member's role, then removes them (BZ-204)", async ({ page }) => {
  const { row, menu, unmocked } = await openMembers(page, "en", "Members");

  await menu.click();
  await page.getByRole("menuitem", { name: "Make Admin" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Update Role" }).click();
  await expect(page.getByText("Member role updated successfully")).toBeVisible();
  await expect(row).toContainText("Admin");

  await menu.click();
  await page.getByRole("menuitem", { name: "Remove Member" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove Member" }).click();
  await expect(page.getByText("Member removed successfully")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(unmocked).toEqual([]);
});

test("removing someone who is already gone is an error, in Spanish (BZ-204)", async ({ page }) => {
  const { menu, unmocked } = await openMembers(page, "es", "Miembros");
  // Another admin removes them while this page still lists them.
  await page.evaluate(
    (memberIdOrEmail) =>
      fetch("/api/auth/organization/remove-member", {
        method: "POST",
        body: JSON.stringify({ memberIdOrEmail }),
      }),
    unnamed.id,
  );

  await menu.click();
  await page.getByRole("menuitem", { name: "Quitar miembro" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Quitar miembro" }).click();

  await expect(page.getByText("No encontramos a ese miembro en la organización.")).toBeVisible();
  await expect(page.getByText("Miembro quitado")).toHaveCount(0);
  expect(unmocked).toEqual([]);
});

test("on a phone, a member's role and menu are on screen", async ({ page }) => {
  const { row, menu, unmocked } = await openMembers(page, "es", "Miembros");
  // The row, not the button: scrolling to the button could hide that it sits off to one side.
  await row.evaluate((element) => element.scrollIntoView({ block: "center" }));

  await expect(row.getByText("Miembro", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll(page);
  expect(unmocked).toEqual([]);
});

test("on a phone, an invitation shows its status and can be canceled", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  const unmocked = await mockApi(page, { signedIn: true, sentInvitations: "some" });
  await page.goto("/organizations", { waitUntil: "networkidle" });
  await openInvitationsTab(page);

  const { email } = pendingInvitation;
  const item = listItem(page, email);
  const cancel = item.getByRole("button", { name: `Cancel invitation for ${email}` });
  await item.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await expect(item.getByText("Pending", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll(page);

  await cancel.click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Yes, cancel invitation" })
    .click();
  await expect(item).toHaveCount(0);
  expect(unmocked).toEqual([]);
});

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  test(`at ${viewport.width}px, members are table rows with their menu on screen`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      window.localStorage.setItem("i18nextLng", "en");
      window.localStorage.setItem("home_tour_completed", "true");
    });
    const unmocked = await mockApi(page, { signedIn: true });
    await page.goto("/organizations", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Members" }).click();

    const row = page.getByRole("tabpanel").getByRole("row").filter({
      hasText: unnamed.user.email,
    });
    await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(
      row.getByRole("button", { name: `Actions for ${unnamed.user.email}` }),
    ).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    expect(unmocked).toEqual([]);
  });
}
