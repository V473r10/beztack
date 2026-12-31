import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { expectNoAxeViolations } from "./axe";
import { auditLayout, describeViolations } from "./layout-audit";
import { EXPIRED_INVITATION_ID, PENDING_INVITATION_ID, subscription } from "./fixtures";
import { type MockOptions, mockApi, UNKNOWN_SUBSCRIPTION_ID } from "./mock-api";
import {
  openCreateOrganizationDialog,
  openInvitationsTab,
  openInviteDialog,
  openMembersTab,
  openOrganizationSettingsTab,
} from "./organization-steps";
import {
  openCadenceChange,
  openDowngrade,
  openDowngradeWarning,
  openPlanPicker,
  openUpgrade,
  pickYearly,
} from "./plan-steps";
import {
  openRegenerateDialog,
  openThemeDialog,
  openTwoFactorDialog,
  regenerateBackupCodes,
  startTwoFactorSetup,
} from "./settings-steps";

/** Where the UI remembers an explicit language choice (`LANGUAGE_STORAGE_KEY` in `create-i18n.ts`). */
const LANGUAGE_STORAGE_KEY = "i18nextLng";
const SETTLE_TIMEOUT_MS = 15_000;
/** `XXXXX-XXXXX`, the dash included. */
const BACKUP_CODE_SLOTS = 11;

/** First-run state of a returning visitor: the onboarding tours would otherwise cover the page. */
const RETURNING_VISITOR_STORAGE = {
  home_tour_completed: "true",
  settings_tour_completed: "true",
};

const LANGUAGES = ["en", "es"] as const;

type AuditedRoute = {
  name: string;
  path: string;
  /** Auth pages are for visitors; every other page is audited as a signed-in App admin. */
  signedIn: boolean;
  /** Account data other than the default Pro Subscription. */
  account?: Omit<MockOptions, "signedIn">;
  /** Gets the page to the state under audit once it has loaded, for screens with no URL of their own. */
  reach?: (page: Page) => Promise<void>;
  /** The state under audit is an open dialog, which `reach` opens. */
  dialog?: boolean;
};

/** Wider than a phone: the confirmation that names it has to wrap it. */
const LONG_EMAIL =
  "maximiliana.fernandez-etcheverry.facturacion@administracion.empresa-de-ejemplo.com.ar";

/** One long word: the page has to break it. */
const LONG_SESSION_ID = "e2e-session-".repeat(5);

/** "Check your email" replaces the magic link form once a link is sent. */
async function requestMagicLink(page: Page): Promise<void> {
  const email = page.locator('input[type="email"]');
  await email.fill(LONG_EMAIL);
  await email.press("Enter");
  await expect(email).toHaveCount(0);
}

/** The demo panel is closed on phones; its test cards only take space once it is open. */
async function openDemoPanel(page: Page): Promise<void> {
  await page.locator("summary").click();
  await expect(page.locator("details code").first()).toBeVisible();
}

/** The backup code is the widest input of the auth pages: 10 characters and a dash on one line. */
async function openBackupCodeTab(page: Page): Promise<void> {
  await page.getByRole("tab").nth(1).click();
  await expect(page.locator("[data-slot=input-otp-slot]")).toHaveCount(BACKUP_CODE_SLOTS);
}

/** The Subscriptions tab is open from the start; Orders is behind the last one. */
async function openOrdersTab(page: Page): Promise<void> {
  const tab = page.getByRole("tab").last();
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** The request is retried before it counts as failed, which takes longer than an assertion waits. */
async function waitForInvitationsError(page: Page): Promise<void> {
  await expect(page.getByRole("alert").filter({ has: page.getByRole("button") })).toBeVisible({
    timeout: SETTLE_TIMEOUT_MS,
  });
}

const ROUTES: AuditedRoute[] = [
  { name: "sign-in", path: "/auth/sign-in", signedIn: false },
  {
    name: "sign-in, demo panel open",
    path: "/auth/sign-in",
    signedIn: false,
    reach: openDemoPanel,
  },
  { name: "two-factor", path: "/auth/sign-in/two-factor", signedIn: false },
  {
    name: "two-factor backup code",
    path: "/auth/sign-in/two-factor",
    signedIn: false,
    reach: openBackupCodeTab,
  },
  { name: "sign-up", path: "/auth/sign-up", signedIn: false },
  { name: "magic-link", path: "/auth/magic-link", signedIn: false },
  {
    name: "magic-link sent",
    path: "/auth/magic-link",
    signedIn: false,
    reach: requestMagicLink,
  },
  {
    name: "magic-link error",
    path: "/auth/magic-link?error=TWO_FACTOR_REQUIRED",
    signedIn: false,
  },
  {
    name: "magic-link error, new link",
    path: "/auth/magic-link?error=INVALID_TOKEN",
    signedIn: false,
  },
  { name: "home", path: "/", signedIn: true },
  { name: "pricing", path: "/pricing", signedIn: true },
  { name: "pricing, visitor", path: "/pricing", signedIn: false },
  { name: "pricing, yearly", path: "/pricing", signedIn: true, reach: pickYearly },
  {
    name: "pricing, plans not loaded",
    path: "/pricing",
    signedIn: true,
    account: { productsFail: true },
  },
  {
    name: "pricing, Upgrade dialog",
    path: "/pricing",
    signedIn: true,
    account: { appAdmin: false },
    reach: openUpgrade,
    dialog: true,
  },
  {
    name: "pricing, Downgrade dialog",
    path: "/pricing",
    signedIn: true,
    account: { appAdmin: false },
    reach: openDowngrade,
    dialog: true,
  },
  {
    name: "pricing, Downgrade warning",
    path: "/pricing",
    signedIn: true,
    account: { appAdmin: false },
    reach: openDowngradeWarning,
    dialog: true,
  },
  {
    name: "pricing, Cadence change dialog",
    path: "/pricing",
    signedIn: true,
    account: { appAdmin: false },
    reach: openCadenceChange,
    dialog: true,
  },
  {
    name: "pricing, Admin tier override dialog",
    path: "/pricing",
    signedIn: true,
    reach: openUpgrade,
    dialog: true,
  },
  { name: "billing", path: "/billing", signedIn: true },
  { name: "billing, orders tab", path: "/billing", signedIn: true, reach: openOrdersTab },
  {
    name: "billing, pending Plan change",
    path: "/billing",
    signedIn: true,
    account: { pendingPlanChange: true },
  },
  {
    name: "billing, canceled with time left",
    path: "/billing",
    signedIn: true,
    account: { subscription: { status: "canceled" } },
  },
  {
    name: "billing, payment overdue",
    path: "/billing",
    signedIn: true,
    account: { subscription: { status: "past_due" } },
  },
  { name: "billing, Free plan", path: "/billing", signedIn: true, account: { subscription: null } },
  {
    name: "billing, plan picker",
    path: "/billing",
    signedIn: true,
    account: { appAdmin: false },
    reach: openPlanPicker,
    dialog: true,
  },
  { name: "organizations", path: "/organizations", signedIn: true },
  { name: "organizations, members", path: "/organizations", signedIn: true, reach: openMembersTab },
  {
    name: "organizations, no invitations",
    path: "/organizations",
    signedIn: true,
    reach: openInvitationsTab,
  },
  {
    name: "organizations, invitations",
    path: "/organizations",
    signedIn: true,
    account: { sentInvitations: "some" },
    reach: openInvitationsTab,
  },
  {
    name: "organizations, settings",
    path: "/organizations",
    signedIn: true,
    reach: openOrganizationSettingsTab,
  },
  {
    name: "organizations, create dialog",
    path: "/organizations",
    signedIn: true,
    reach: openCreateOrganizationDialog,
    dialog: true,
  },
  {
    name: "organizations, invite dialog",
    path: "/organizations",
    signedIn: true,
    reach: openInviteDialog,
    dialog: true,
  },
  {
    name: "accept-invitation, pending",
    path: `/accept-invitation/${PENDING_INVITATION_ID}`,
    signedIn: true,
  },
  {
    name: "accept-invitation, expired",
    path: `/accept-invitation/${EXPIRED_INVITATION_ID}`,
    signedIn: true,
  },
  {
    name: "accept-invitation, signed out",
    path: `/accept-invitation/${PENDING_INVITATION_ID}`,
    signedIn: false,
  },
  { name: "settings", path: "/settings", signedIn: true },
  {
    name: "settings, one invitation",
    path: "/settings",
    signedIn: true,
    account: { receivedInvitations: "one" },
  },
  {
    name: "settings, invitations failed",
    path: "/settings",
    signedIn: true,
    account: { receivedInvitations: "fail" },
    reach: waitForInvitationsError,
  },
  {
    name: "settings, two-factor setup",
    path: "/settings",
    signedIn: true,
    reach: startTwoFactorSetup,
  },
  {
    name: "settings, two-factor on",
    path: "/settings",
    signedIn: true,
    account: { twoFactorEnabled: true },
  },
  {
    name: "settings, password to turn two-factor on",
    path: "/settings",
    signedIn: true,
    reach: openTwoFactorDialog,
    dialog: true,
  },
  {
    name: "settings, password to turn two-factor off",
    path: "/settings",
    signedIn: true,
    account: { twoFactorEnabled: true },
    reach: openTwoFactorDialog,
    dialog: true,
  },
  {
    name: "settings, password for new backup codes",
    path: "/settings",
    signedIn: true,
    account: { twoFactorEnabled: true },
    reach: openRegenerateDialog,
    dialog: true,
  },
  {
    name: "settings, new backup codes",
    path: "/settings",
    signedIn: true,
    account: { twoFactorEnabled: true },
    reach: regenerateBackupCodes,
    dialog: true,
  },
  {
    name: "settings, theme dialog",
    path: "/settings",
    signedIn: true,
    reach: openThemeDialog,
    dialog: true,
  },
  { name: "checkout-confirm, no plan", path: "/checkout-confirm", signedIn: true },
  {
    name: "checkout-confirm",
    path: "/checkout-confirm?tier=ultimate&billingPeriod=yearly",
    signedIn: true,
  },
  {
    name: "checkout-success",
    path: `/checkout-success?session_id=${LONG_SESSION_ID}&organization_id=org_1`,
    signedIn: true,
  },
  {
    name: "checkout-success, plan not there yet",
    path: `/checkout-success?session_id=${LONG_SESSION_ID}`,
    signedIn: true,
    account: { subscription: null },
  },
  {
    name: "subscription-welcome",
    path: `/subscription-welcome?preapproval_id=${subscription.id}`,
    signedIn: true,
  },
  {
    name: "subscription-welcome, visitor",
    path: `/subscription-welcome?preapproval_id=${subscription.id}`,
    signedIn: false,
  },
  {
    name: "subscription-welcome, pending",
    path: `/subscription-welcome?preapproval_id=${subscription.id}`,
    signedIn: true,
    account: { subscription: { status: "pending" } },
  },
  { name: "subscription-welcome, no id", path: "/subscription-welcome", signedIn: true },
  {
    name: "subscription-welcome, not found",
    path: `/subscription-welcome?preapproval_id=${UNKNOWN_SUBSCRIPTION_ID}`,
    signedIn: true,
  },
  { name: "admin", path: "/admin", signedIn: true },
  { name: "admin/users", path: "/admin/users", signedIn: true },
  { name: "admin/analytics", path: "/admin/analytics", signedIn: true },
  { name: "admin/plans", path: "/admin/plans", signedIn: true },
  { name: "admin/plan-changes", path: "/admin/plan-changes", signedIn: true },
];

/** Top-level groups of `en.json`: a visible `group.something` is a key that never got translated. */
const keyNamespaces = Object.keys(
  JSON.parse(readFileSync(new URL("../src/lib/i18n/locales/en.json", import.meta.url), "utf8")),
);

for (const language of LANGUAGES) {
  test.describe(`mobile layout (${language})`, () => {
    for (const route of ROUTES) {
      test(`${route.name} has no layout or accessibility problems`, async ({ page }) => {
        await page.addInitScript(
          (entries: Record<string, string>) => {
            for (const [key, value] of Object.entries(entries)) {
              window.localStorage.setItem(key, value);
            }
          },
          { ...RETURNING_VISITOR_STORAGE, [LANGUAGE_STORAGE_KEY]: language },
        );
        const unmocked = await mockApi(page, { signedIn: route.signedIn, ...route.account });

        await page.goto(route.path);
        await page.waitForLoadState("networkidle");
        // Wait out the route guards and loading spinners before looking at the page.
        await expect(page.locator(".animate-spin, [aria-label='Loading']")).toHaveCount(0, {
          timeout: SETTLE_TIMEOUT_MS,
        });
        await route.reach?.(page);

        // A redirect means the page under audit is not the one asked for (for example a guard bounced us).
        // `reach` may change the query, as the tabs of /organizations do, but not the page.
        const asked = new URL(route.path, page.url());
        const { pathname, search } = new URL(page.url());
        expect(pathname, "route was redirected").toBe(asked.pathname);
        if (!route.reach) {
          expect(search, "route was redirected").toBe(asked.search);
        }
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        // A dialog nobody asked for covers the page, so the audit would pass without looking at it.
        await expect(
          page.locator("[role=dialog], [role=alertdialog]"),
          route.dialog ? "the dialog under audit is open" : "a dialog covers the page",
        ).toHaveCount(route.dialog ? 1 : 0);

        await expect(page.locator("h1"), "every page has exactly one <h1>").toHaveCount(1);

        const violations = await auditLayout(page, keyNamespaces);
        expect(
          violations,
          `layout problems on ${route.path}:\n${describeViolations(violations)}`,
        ).toEqual([]);
        await expectNoAxeViolations(page, route.path);
        expect(unmocked, "API requests with no fixture in e2e/mock-api.ts").toEqual([]);
      });
    }
  });
}
