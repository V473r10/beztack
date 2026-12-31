import { expect, test } from "@playwright/test";
import { organization } from "./fixtures";
import { mockApi } from "./mock-api";

const other = { ...organization, id: "org_2", name: "Analytical Engine Research", slug: "engine" };

test("the gear of another organization opens that one's settings", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  await mockApi(page, { signedIn: true });
  let active = organization;
  await page.route("**/api/auth/organization/list", (route) =>
    route.fulfill({ json: [organization, other] }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({ json: active }),
  );
  await page.route("**/api/auth/organization/set-active", (route) => {
    active = route.request().postDataJSON().organizationId === other.id ? other : organization;
    return route.fulfill({ json: active });
  });

  await page.goto("/organizations", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: `Manage ${other.name}` }).click();

  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const settings = page.getByRole("tabpanel");
  await expect(settings).toContainText(other.name);
  await expect(settings).not.toContainText(organization.name);

  await page.reload({ waitUntil: "networkidle" });
  await expect(settings).toContainText(other.name);
});
