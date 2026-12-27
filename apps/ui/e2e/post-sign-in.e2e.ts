import { expect, type Page, type Request, test } from "@playwright/test";
import { adminUser, membershipStatus } from "./fixtures";
import { mockApi } from "./mock-api";

/**
 * Where a person lands once the session starts (BZ-195). The mocked session is empty until the
 * sign-in request succeeds, as with the real API: a session that is there from the start hides the
 * gap between "the API signed them in" and "the UI knows it".
 */

const SIGN_IN = "/auth/sign-in";
const SIGN_UP = "/auth/sign-up";
const TWO_FACTOR = "/auth/sign-in/two-factor";
const PASSWORD = "Str0ng!passphrase";
const SLOW_SESSION_MS = 1500;
const QUIET_MS = 500;

type World = {
  signedIn: boolean;
  /** Every distinct in-app URL the page went through since the last `visited.length = 0`. */
  visited: string[];
  /** Full page loads so far. The app moves the person without one, unless the session fails. */
  loads: number;
  /** Resolves once no request is open and nothing was asked or visited for a moment. */
  settled: () => Promise<void>;
};

async function openAs(page: Page, path: string, signedIn = false): Promise<World> {
  const open = new Set<Request>();
  let lastActivity = Date.now();
  const world: World = {
    signedIn,
    visited: [],
    loads: 0,
    // Playwright's "networkidle" counts once per document, so it says nothing after a sign-in.
    settled: () =>
      expect
        .poll(() => open.size === 0 && Date.now() - lastActivity > QUIET_MS, { timeout: 15_000 })
        .toBe(true),
  };
  page.on("request", (request) => {
    open.add(request);
    lastActivity = Date.now();
  });
  const close = (request: Request) => {
    open.delete(request);
    lastActivity = Date.now();
  };
  page.on("requestfinished", close);
  page.on("requestfailed", close);
  await page.addInitScript(() => {
    window.localStorage.setItem("i18nextLng", "en");
    window.localStorage.setItem("home_tour_completed", "true");
  });
  await mockApi(page, { signedIn: () => world.signedIn });
  for (const endpoint of [
    "sign-in/email",
    "sign-up/email",
    "two-factor/verify-totp",
    "two-factor/verify-backup-code",
  ]) {
    await page.route(`**/api/auth/${endpoint}`, async (route) => {
      world.signedIn = true;
      await route.fulfill({ json: { token: "e2e-session-token", user: adminUser } });
    });
  }
  await page.route("**/api/auth/sign-out", async (route) => {
    world.signedIn = false;
    await route.fulfill({ json: { success: true } });
  });
  page.on("domcontentloaded", () => {
    world.loads += 1;
  });
  page.on("framenavigated", (frame) => {
    lastActivity = Date.now();
    const { pathname, search, hash } = new URL(frame.url());
    const location = `${pathname}${search}${hash}`;
    if (frame === page.mainFrame() && world.visited.at(-1) !== location) {
      world.visited.push(location);
    }
  });
  // Settled, not just loaded: a late session answer re-renders the page and drops what was typed.
  await page.goto(path, { waitUntil: "networkidle" });
  return world;
}

const withNext = (path: string, next: string) => `${path}?next=${encodeURIComponent(next)}`;

async function submitPassword(page: Page) {
  await page.locator('input[type="email"]').fill(adminUser.email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator("form [type=submit]").click();
}

async function submitSignUp(page: Page) {
  await page.locator('input[autocomplete="name"]').fill(adminUser.name);
  await page.locator('input[type="email"]').fill(adminUser.email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('input[type="password"]').last().fill(PASSWORD);
  await page.locator("form [type=submit]").click();
}

async function submitTotp(page: Page) {
  await page.getByRole("textbox", { name: "Authenticator app code" }).pressSequentially("123456");
  await page.locator("form [type=submit]").click();
}

async function submitBackupCode(page: Page) {
  await page.getByRole("tab").nth(1).click();
  await page.getByRole("textbox", { name: "Backup code" }).pressSequentially("AbC12-WMWMW");
  await page.locator("form [type=submit]").click();
}

/** Waits until nothing moves the person any more, then checks where they are. */
async function expectSettledOn(page: Page, world: World, location: string) {
  await world.settled();
  await expect(page.locator("h1").first()).toBeAttached();
  const { pathname, search, hash } = new URL(page.url());
  expect(`${pathname}${search}${hash}`).toBe(location);
}

const METHODS = [
  { name: "password sign-in", path: SIGN_IN, submit: submitPassword },
  { name: "sign-up", path: SIGN_UP, submit: submitSignUp },
  { name: "authenticator code", path: TWO_FACTOR, submit: submitTotp },
  { name: "backup code", path: TWO_FACTOR, submit: submitBackupCode },
] as const;

const CHECKOUT = "/checkout-confirm?tier=pro&billingPeriod=yearly";

for (const { name, path, submit } of METHODS) {
  test.describe(name, () => {
    for (const next of ["/billing", CHECKOUT]) {
      test(`goes straight to ${next}`, async ({ page }) => {
        const world = await openAs(page, withNext(path, next));
        world.visited.length = 0;

        await submit(page);

        await expect.poll(() => world.visited.length).toBeGreaterThan(0);
        await expectSettledOn(page, world, next);
        expect(world.visited).toEqual([next]);
        expect(world.loads).toBe(1);
      });
    }

    test("goes straight home without next", async ({ page }) => {
      const world = await openAs(page, path);
      world.visited.length = 0;

      await submit(page);

      await expect.poll(() => world.visited.length).toBeGreaterThan(0);
      await expectSettledOn(page, world, "/");
      expect(world.visited).toEqual(["/"]);
      expect(world.loads).toBe(1);
    });
  });
}

test("sign-up from an invitation comes back to accept it", async ({ page }) => {
  const world = await openAs(page, withNext(SIGN_UP, "/accept-invitation/inv_1"));
  await page.route("**/api/invitations/inv_1", (route) =>
    route.fulfill({
      json: {
        id: "inv_1",
        role: "member",
        status: "pending",
        expiresAt: "2099-01-01T00:00:00.000Z",
        organization: { name: "Acme", logo: null },
      },
    }),
  );
  world.visited.length = 0;

  await submitSignUp(page);

  await expect(page.getByRole("button", { name: "Accept" })).toBeVisible();
  await world.settled();
  expect(world.visited).toEqual(["/accept-invitation/inv_1"]);
});

test("password sign-in keeps next through the two-factor step", async ({ page }) => {
  const world = await openAs(page, withNext(SIGN_IN, CHECKOUT));
  await page.route("**/api/auth/sign-in/email", (route) =>
    route.fulfill({ json: { twoFactorRedirect: true } }),
  );

  await submitPassword(page);
  await page.waitForURL(`**${withNext(TWO_FACTOR, CHECKOUT)}`);
  await world.settled();
  await submitTotp(page);

  await page.waitForURL(`**${CHECKOUT}`);
  await expectSettledOn(page, world, CHECKOUT);
});

test("Back after signing in does not return to the form", async ({ page }) => {
  const world = await openAs(page, "/pricing");
  await page.goto(withNext(SIGN_IN, "/billing"), { waitUntil: "networkidle" });
  await submitPassword(page);
  await page.waitForURL("**/billing");
  await expectSettledOn(page, world, "/billing");

  await page.goBack();

  await expectSettledOn(page, world, "/pricing");
});

test.describe("when the session is slow or fails after a successful sign-in", () => {
  test("a slow answer still ends on next", async ({ page }) => {
    const world = await openAs(page, withNext(SIGN_IN, CHECKOUT));
    await page.route("**/api/auth/get-session", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_SESSION_MS));
      await route.fallback();
    });
    world.visited.length = 0;

    await submitPassword(page);

    await page.waitForURL(`**${CHECKOUT}`);
    await expectSettledOn(page, world, CHECKOUT);
    expect(world.visited).toEqual([CHECKOUT]);
  });

  test("leaving the form while it waits is not undone", async ({ page }) => {
    const world = await openAs(page, "/pricing");
    // Moves inside the app, so Back does not reload the page and the form keeps waiting.
    await page.evaluate(
      (path) => {
        window.history.pushState({}, "", path);
        window.dispatchEvent(new PopStateEvent("popstate"));
      },
      withNext(SIGN_IN, "/billing"),
    );
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await world.settled();
    let asked = false;
    await page.route("**/api/auth/get-session", async (route) => {
      asked = true;
      await new Promise((resolve) => setTimeout(resolve, SLOW_SESSION_MS));
      await route.fallback();
    });

    await submitPassword(page);
    await expect.poll(() => asked).toBe(true);
    await page.goBack();

    await expectSettledOn(page, world, "/pricing");
    expect(world.loads).toBe(1);
  });

  test("a failed answer is asked again on a fresh load of next", async ({ page }) => {
    const world = await openAs(page, withNext(SIGN_IN, CHECKOUT));
    let failing = true;
    await page.route("**/api/auth/get-session", (route) =>
      failing ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
    );
    page.on("domcontentloaded", () => {
      failing = false;
    });

    await submitPassword(page);

    await expect.poll(() => failing).toBe(false);
    await expectSettledOn(page, world, CHECKOUT);
  });

  test("an answer that keeps failing gives the form back, with next", async ({ page }) => {
    const world = await openAs(page, withNext(SIGN_IN, "/billing"));
    await page.route("**/api/auth/get-session", (route) =>
      route.fulfill({ status: 500, json: {} }),
    );
    world.visited.length = 0;

    await submitPassword(page);

    await expect.poll(() => world.visited.length).toBeGreaterThan(1);
    await expect(page.locator("form [type=submit]")).toBeEnabled();
    await expectSettledOn(page, world, withNext(SIGN_IN, "/billing"));
    expect(world.visited).toEqual(["/billing", withNext(SIGN_IN, "/billing")]);
  });
});

test.describe("already signed in", () => {
  for (const [title, path, target] of [
    ["sign-in goes to next", withNext(SIGN_IN, CHECKOUT), CHECKOUT],
    ["a failed magic link goes to next", "/auth/magic-link?next=%2Fbilling&error=X", "/billing"],
    ["no next goes home", SIGN_IN, "/"],
    ["an external next goes home", withNext(SIGN_IN, "https://evil.example/x"), "/"],
    ["a protocol-relative next goes home", withNext(SIGN_IN, "//evil.example/x"), "/"],
    ["an auth page as next goes home", withNext(SIGN_IN, withNext(SIGN_IN, "/billing")), "/"],
  ] as const) {
    test(title, async ({ page }) => {
      const world = await openAs(page, path, true);

      await expectSettledOn(page, world, target);
      expect(world.visited).toEqual([path, target]);
    });
  }
});

test("a next the person's role cannot open ends at home, once", async ({ page }) => {
  const world = await openAs(page, withNext(SIGN_IN, "/admin"));
  await page.route("**/api/membership/status*", (route) =>
    route.fulfill({
      json: { ...membershipStatus, data: { ...membershipStatus.data, isAppAdmin: false } },
    }),
  );
  world.visited.length = 0;

  await submitPassword(page);

  await expect.poll(() => world.visited.at(-1)).toBe("/");
  await expectSettledOn(page, world, "/");
  expect(world.visited).toEqual(["/admin", "/"]);
});

test("the page a magic link opens keeps its query string", async ({ page }) => {
  // The API verifies the link and redirects here with the session already created.
  const world = await openAs(page, CHECKOUT, true);

  await expectSettledOn(page, world, CHECKOUT);
  expect(world.visited).toEqual([CHECKOUT]);
});

test("signing out from a protected page stays on the sign-in form", async ({ page }) => {
  const world = await openAs(page, "/billing", true);
  await page.locator("[data-slot=sidebar-trigger]").click();
  const footer = page.locator("[data-mobile=true] [data-slot=sidebar-footer]");
  await footer.getByRole("button").last().click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();

  await world.settled();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(SIGN_IN);
});
