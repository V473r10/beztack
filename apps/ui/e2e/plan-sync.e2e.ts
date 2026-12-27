import { expect, type Page, test } from "@playwright/test";
import { mockApi } from "./mock-api";

async function openPlanSync(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  await mockApi(page, { signedIn: true });
}

/** Answers `path` in turn with `answers` (the last one repeats) and records the bodies sent. */
async function answer(
  page: Page,
  path: string,
  answers: { status: number; body: unknown }[],
): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const { status, body } = answers[Math.min(sent.length, answers.length - 1)];
      sent.push(route.request().postDataJSON());
      await route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    },
  );
  return sent;
}

test("a product without a tier is imported with the tier the App admin chooses", async ({
  page,
}) => {
  await openPlanSync(page);
  const sent = await answer(page, "/api/auth/admin/plans/import", [{ status: 200, body: {} }]);
  await page.goto("/admin/plans");

  const importButton = page.getByRole("button", { name: "Import to DB" });
  await expect(importButton).toBeDisabled();
  await page.getByRole("combobox", { name: "Tier" }).last().click();
  await page.getByRole("option", { name: "Pro" }).click();
  await importButton.click();

  await expect(page.getByText("Plan imported successfully")).toBeVisible();
  expect(sent).toEqual([{ remoteProductId: "prod_pro_month", canonicalTierId: "pro" }]);
});

test("the tier of an out-of-sync plan can be corrected, after the quota confirmation", async ({
  page,
}) => {
  await openPlanSync(page);
  const sent = await answer(page, "/api/auth/admin/plans/imported_ultimate", [
    {
      status: 409,
      body: {
        message: "Confirm to save it.",
        data: {
          code: "storage_quota_confirmation_required",
          preview: { owners: [], excessBytes: 0 },
        },
      },
    },
    { status: 200, body: {} },
  ]);
  await page.goto("/admin/plans");

  await page.getByRole("combobox", { name: "Tier" }).first().click();
  await page.getByRole("option", { name: "Ultimate" }).click();
  await page.getByRole("button", { name: "Save tier" }).click();
  await page.getByRole("button", { name: "Lower the quotas" }).click();

  await expect(page.getByText("Plan updated successfully")).toBeVisible();
  expect(sent).toEqual([
    { canonicalTierId: "ultimate" },
    { canonicalTierId: "ultimate", confirm: true },
  ]);
});
