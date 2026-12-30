import { expect, type Page, test } from "@playwright/test";
import { subscription } from "./fixtures";
import { CHECKOUT_PATH, type MockOptions, mockApi } from "./mock-api";

/**
 * What `/billing`, `/pricing` and the checkout pages send to the server, whatever they look like
 * (BZ-185): each payment action sends its one request, and looking around sends no write.
 */

const PORTAL_PATH = "/api/auth/customer/portal";

type SentRequest = { method: string; path: string; body: unknown };

/** Opens `path` as a subscriber who is no App admin; collects every write sent from then on. */
async function openPage(
  page: Page,
  path: string,
  options: Partial<MockOptions> = {},
): Promise<SentRequest[]> {
  const writes: SentRequest[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && request.method() !== "GET") {
      writes.push({ method: request.method(), path: pathname, body: request.postDataJSON() });
    }
  });
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  await mockApi(page, { signedIn: true, appAdmin: false, ...options });
  await page.goto(path, { waitUntil: "networkidle" });
  return writes;
}

const openBilling = (page: Page, options?: Partial<MockOptions>) =>
  openPage(page, "/billing", options);

const openPricing = (page: Page, options?: Partial<MockOptions>) =>
  openPage(page, "/pricing", options);

test.describe("payment requests from /billing", () => {
  test("Keep current plan cancels the Pending Plan change once", async ({ page }) => {
    const writes = await openBilling(page, { pendingPlanChange: true });
    const keep = page.getByRole("button", { name: "Keep current plan" });

    await keep.click();

    await expect(keep).toHaveCount(0);
    expect(writes).toEqual([
      {
        method: "DELETE",
        path: "/api/subscriptions/plan-change/pending",
        body: { organizationId: "org_1" },
      },
    ]);
  });

  test("opening every tab sends no write", async ({ page }) => {
    const writes = await openBilling(page, { pendingPlanChange: true });

    for (const name of ["Subscriptions", "Order History"]) {
      const tab = page.getByRole("tab", { name });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await page.waitForLoadState("networkidle");
    }

    expect(writes).toEqual([]);
  });

  test("Manage Billing asks for the billing portal and nothing else", async ({ page }) => {
    const writes = await openBilling(page);
    const portalRequests: string[] = [];
    await page.route(`**${PORTAL_PATH}`, (route) => {
      portalRequests.push(route.request().method());
      return route.fulfill({ json: { url: "about:blank", redirect: false } });
    });

    await page.getByRole("button", { name: "Manage Billing" }).click();

    await expect(page.getByText("Opening billing portal...")).toBeVisible();
    expect(portalRequests).toHaveLength(1);
    expect(writes.filter(({ path }) => path !== PORTAL_PATH)).toEqual([]);
  });
});

test("the plan renews, or lasts until the pending change starts", async ({ page }) => {
  await openBilling(page);
  await expect(page.getByText("Renews on December 1, 2099")).toHaveCount(2);

  await openBilling(page, { pendingPlanChange: true });
  await expect(page.getByText("Your plan changes to Basic")).toContainText("December 1, 2099");
  await expect(page.getByText("Current plan until December 1, 2099")).toHaveCount(2);
  await expect(page.getByText("Renews on")).toHaveCount(0);
});

const PREVIEW_PATH = "/api/subscriptions/plan-change/preview";
const ACCEPT_PATH = "/api/subscriptions/plan-change/accept";

function previewOf(targetTierId: string, targetBillingCadence: "monthly" | "yearly"): SentRequest {
  return {
    method: "POST",
    path: PREVIEW_PATH,
    body: { targetTierId, targetBillingCadence },
  };
}

test.describe("payment requests from /pricing", () => {
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
  const pickYearly = (page: Page) => page.getByRole("radio", { name: "Yearly" }).click();

  for (const { cadence, productId } of [
    { cadence: "monthly", productId: "prod_ultimate_month" },
    { cadence: "yearly", productId: "prod_ultimate_year" },
  ] as const) {
    test(`a member with no Subscription checks out the ${cadence} product`, async ({ page }) => {
      const writes = await openPricing(page, { subscription: null });
      if (cadence === "yearly") {
        await pickYearly(page);
      }

      await button(page, "Subscribe").last().click();

      await page.waitForURL(`**${CHECKOUT_PATH}`);
      expect(writes).toEqual([
        {
          method: "POST",
          path: "/api/subscriptions/checkout",
          body: expect.objectContaining({
            productId,
            billingPeriod: cadence,
            organizationId: "org_1",
          }),
        },
      ]);
    });
  }

  test("a visitor goes to sign-up with the plan they picked, and sends nothing", async ({
    page,
  }) => {
    const writes = await openPricing(page, { signedIn: false });
    await pickYearly(page);

    await button(page, "Subscribe").last().click();

    await page.waitForURL("**/auth/sign-up?**");
    expect(new URL(page.url()).searchParams.get("next")).toBe(
      "/checkout-confirm?tier=ultimate&billingPeriod=yearly",
    );
    expect(writes).toEqual([]);
  });

  test("an Upgrade is accepted only after confirming its preview", async ({ page }) => {
    const writes = await openPricing(page);

    await button(page, "Upgrade").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("$84.50")).toBeVisible();
    await expect(dialog.getByText("-$14.50")).toBeVisible();
    expect(writes).toEqual([previewOf("ultimate", "monthly")]);

    await dialog.getByRole("button", { name: "Confirm Upgrade" }).click();

    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([
      previewOf("ultimate", "monthly"),
      {
        method: "POST",
        path: ACCEPT_PATH,
        body: {
          confirmedPrice: {
            amount: 8450,
            currency: "USD",
            direction: "upgrade",
            fullAmount: 9900,
          },
          organizationId: "org_1",
          targetBillingCadence: "monthly",
          targetPricingCatalogPlanId: "prod_ultimate_month",
        },
      },
    ]);
  });

  test("a Plan change cannot be accepted before its preview loads", async ({ page }) => {
    const writes = await openPricing(page);
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(`**${PREVIEW_PATH}`, async (route) => {
      await held;
      await route.fallback();
    });

    await button(page, "Upgrade").click();
    const confirm = page.getByRole("dialog").getByRole("button", { name: "Confirm Upgrade" });
    await expect(page.getByText("Calculating your plan change...")).toBeVisible();
    await expect(confirm).toBeDisabled();

    answer();
    await expect(confirm).toBeEnabled();
    expect(writes).toEqual([previewOf("ultimate", "monthly")]);
  });

  test("a Downgrade also needs its checkbox", async ({ page }) => {
    const writes = await openPricing(page);

    await button(page, "Downgrade").click();
    await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
    const warning = page.getByRole("alertdialog");
    const confirm = warning.getByRole("button", { name: "Confirm Downgrade" });
    await expect(confirm).toBeDisabled();
    expect(writes).toEqual([previewOf("basic", "monthly")]);

    await warning.getByRole("checkbox").click();
    await confirm.click();

    await expect(warning).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({
      path: ACCEPT_PATH,
      body: { targetPricingCatalogPlanId: "prod_basic_month" },
    });
  });

  test("another billing period in the dialog asks for a new preview", async ({ page }) => {
    const writes = await openPricing(page);

    await button(page, "Upgrade").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("$84.50")).toBeVisible();
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: "Yearly" }).click();

    await expect(dialog.getByText("$975.50")).toBeVisible();
    expect(writes).toEqual([previewOf("ultimate", "monthly"), previewOf("ultimate", "yearly")]);
  });

  test("the closing button offers a subscriber the same dialog, not a checkout", async ({
    page,
  }) => {
    const writes = await openPricing(page, {
      subscription: { productId: "prod_basic_month", productName: "Basic - Monthly" },
    });

    await page.getByRole("button", { name: "Get Started with Pro" }).click();

    await expect(page.getByRole("dialog")).toHaveCount(1);
    expect(writes).toEqual([previewOf("pro", "monthly")]);
  });
});

test.describe("payment requests from the checkout pages", () => {
  for (const { cadence, productId } of [
    { cadence: "monthly", productId: "prod_ultimate_month" },
    { cadence: "yearly", productId: "prod_ultimate_year" },
  ] as const) {
    test(`Continue to checkout checks out the ${cadence} product once`, async ({ page }) => {
      const writes = await openPage(
        page,
        `/checkout-confirm?tier=ultimate&billingPeriod=${cadence}`,
        { subscription: null },
      );
      expect(writes).toEqual([]);

      await page.getByRole("button", { name: "Continue to checkout" }).click();

      await page.waitForURL(`**${CHECKOUT_PATH}`);
      expect(writes).toEqual([
        {
          method: "POST",
          path: "/api/subscriptions/checkout",
          body: expect.objectContaining({
            productId,
            billingPeriod: cadence,
            organizationId: "org_1",
          }),
        },
      ]);
    });
  }

  test("opening the success page shows the transaction ids and sends no write", async ({
    page,
  }) => {
    const writes = await openPage(page, "/checkout-success?session_id=cs_1&organization_id=org_1");

    await expect(page.getByText("cs_1")).toBeVisible();
    await expect(page.getByText("org_1")).toBeVisible();
    expect(writes).toEqual([]);
  });

  test("opening the welcome page sends no write", async ({ page }) => {
    const writes = await openPage(page, `/subscription-welcome?preapproval_id=${subscription.id}`);

    await expect(page.getByText(`Reference: ${subscription.id}`)).toBeVisible();
    await expect(page.getByText("$29.00")).toBeVisible();
    expect(writes).toEqual([]);
  });
});
