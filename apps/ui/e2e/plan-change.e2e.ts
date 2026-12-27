import { expect, type Page, test } from "@playwright/test";
import { mockApi } from "./mock-api";

/** A subscriber on Pro changes plan at phone size, and pays only what they confirmed (BZ-196, BZ-197). */

const ACCEPT_PATH = "/api/subscriptions/plan-change/accept";
const PAYMENT_PAGE = "https://pay.example.test/preapproval/1";

/** Opens `path` as a subscriber who is no App admin; answers every acceptance sent so far. */
async function openAsSubscriber(page: Page, path: string): Promise<unknown[]> {
  const acceptances: unknown[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === ACCEPT_PATH) {
      acceptances.push(request.postDataJSON());
    }
  });
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  await mockApi(page, { signedIn: true, appAdmin: false });
  await page.goto(path, { waitUntil: "networkidle" });
  return acceptances;
}

const ENTRIES = [
  {
    path: "/billing",
    async chooseUltimate(page: Page) {
      await page.getByRole("button", { name: "Change Plan" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Upgrade", exact: true }).click();
    },
  },
  {
    path: "/checkout-confirm?tier=ultimate&billingPeriod=monthly",
    async chooseUltimate(page: Page) {
      await page.getByRole("button", { name: "Continue to checkout" }).click();
    },
  },
] as const;

for (const { path, chooseUltimate } of ENTRIES) {
  test.describe(`Upgrade from ${path}`, () => {
    test("shows the price first and accepts only on confirm", async ({ page }) => {
      const acceptances = await openAsSubscriber(page, path);

      await chooseUltimate(page);
      const dialog = page.getByRole("dialog");
      await expect(dialog).toHaveCount(1);
      await expect(dialog.getByText("$84.50")).toBeVisible();
      const confirm = dialog.getByRole("button", { name: "Confirm Upgrade" });
      await expect(confirm).toBeInViewport();
      expect(acceptances).toEqual([]);

      await confirm.click();

      await expect(page.getByText("Plan change accepted successfully!")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(acceptances).toEqual([
        expect.objectContaining({
          targetBillingCadence: "monthly",
          targetPricingCatalogPlanId: "prod_ultimate_month",
        }),
      ]);
    });

    test("goes to the payment page when the Upgrade has one", async ({ page }) => {
      await openAsSubscriber(page, path);
      await page.route(`**${ACCEPT_PATH}`, (route) =>
        route.fulfill({
          json: {
            planChangeAcceptance: {
              kind: "plan-change-acceptance",
              direction: "upgrade",
              firstPayment: { status: "pending" },
              membershipMoved: false,
              redirectUrl: PAYMENT_PAGE,
            },
          },
        }),
      );
      await page.route(PAYMENT_PAGE, (route) =>
        route.fulfill({ contentType: "text/html", body: "<h1>Pay</h1>" }),
      );

      await chooseUltimate(page);
      await page.getByRole("dialog").getByRole("button", { name: "Confirm Upgrade" }).click();

      await page.waitForURL(PAYMENT_PAGE);
    });
  });
}
