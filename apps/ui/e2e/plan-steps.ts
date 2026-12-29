import { expect, type Page } from "@playwright/test";

/** Ways to reach the states of the plan pages that have no URL, in either language. */

const button = (page: Page, name: RegExp) => page.getByRole("button", { name });

export async function pickYearly(page: Page): Promise<void> {
  const yearly = page.getByRole("radio").last();
  await yearly.click();
  await expect(yearly).toHaveAttribute("aria-checked", "true");
}

async function waitForPreview(page: Page): Promise<void> {
  await expect(page.locator("[role=dialog] .animate-spin")).toHaveCount(0);
}

export async function openUpgrade(page: Page): Promise<void> {
  await button(page, /^(Upgrade|Mejorar)$/).click();
  await waitForPreview(page);
}

export async function openDowngrade(page: Page): Promise<void> {
  await button(page, /^(Downgrade|Reducir)$/).click();
  await waitForPreview(page);
}

export async function openCadenceChange(page: Page): Promise<void> {
  await pickYearly(page);
  await button(page, /^(Switch billing|Cambiar facturación)$/).click();
  await waitForPreview(page);
}

export async function openDowngradeWarning(page: Page): Promise<void> {
  await openDowngrade(page);
  await button(page, /^(Continue|Continuar)$/).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
}

/** `/billing`'s dialog with the plans to change to. */
export async function openPlanPicker(page: Page): Promise<void> {
  await button(page, /^(Change Plan|Cambiar de plan)$/).click();
  await expect(page.getByRole("dialog").getByRole("radio")).toHaveCount(2);
}
