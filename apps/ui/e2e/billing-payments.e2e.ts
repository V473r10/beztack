import { expect, type Page, test } from "@playwright/test";
import { type MockOptions, mockApi } from "./mock-api";

/**
 * What `/billing` sends to the server, whatever it looks like (BZ-185): each payment action sends
 * its one request, and looking around sends no write.
 */

const PORTAL_PATH = "/api/auth/customer/portal";

type SentRequest = { method: string; path: string; body: unknown };

/** Opens `/billing` as a subscriber who is no App admin; collects every write sent from then on. */
async function openBilling(page: Page, options: Partial<MockOptions> = {}): Promise<SentRequest[]> {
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
  await page.goto("/billing", { waitUntil: "networkidle" });
  return writes;
}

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
