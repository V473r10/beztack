import { expect, type Page } from "@playwright/test";

/** Ways to reach the states of `/organizations` that have no URL, in either language. */

/** The tabs in the order the page lists them: their names change with the language. */
const TABS = ["overview", "members", "invitations", "settings"] as const;

export async function openOrganizationTab(page: Page, tab: (typeof TABS)[number]): Promise<void> {
  const trigger = page.getByRole("tab").nth(TABS.indexOf(tab));
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-selected", "true");
  // The tab's own requests: auditing its skeletons would pass without looking at it.
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("tabpanel").locator("[data-slot=skeleton]")).toHaveCount(0);
}

export const openMembersTab = (page: Page) => openOrganizationTab(page, "members");
export const openInvitationsTab = (page: Page) => openOrganizationTab(page, "invitations");
export const openOrganizationSettingsTab = (page: Page) => openOrganizationTab(page, "settings");

export async function openCreateOrganizationDialog(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^(Create Organization|Crear organización)$/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

export async function openInviteDialog(page: Page): Promise<void> {
  await openMembersTab(page);
  await page.getByRole("button", { name: /^(Invite Members|Invitar miembros)$/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
