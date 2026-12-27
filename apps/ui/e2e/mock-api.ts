import type { Page, Route } from "@playwright/test";
import {
  adminUser,
  failedPlanChanges,
  membershipStatus,
  membershipStatusWithOverride,
  metrics,
  organization,
  pendingDowngrade,
  planChangePreview,
  products,
  session,
  storageUsage,
  subscriberUser,
  subscription,
  syncStatus,
  users,
} from "./fixtures";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type Handler = (url: URL) => unknown;

const JSON_HEADERS = { "content-type": "application/json" };

export type MockOptions = {
  signedIn: boolean | (() => boolean);
  tierOverride?: boolean;
  /** An App admin, or a subscriber who owns the organization. */
  appAdmin?: boolean;
  /** Changes to the Pro Subscription, or `null` for an organization on the Free plan. */
  subscription?: Partial<typeof subscription> | null;
  /** A Downgrade waits for the renewal, until the page cancels it. */
  pendingPlanChange?: boolean;
};

/** `METHOD /path` -> response body. Paths are matched exactly, query strings ignored. */
function buildRoutes({
  signedIn,
  tierOverride = false,
  appAdmin = true,
  subscription: subscriptionChanges = {},
  pendingPlanChange = false,
}: MockOptions): Record<string, Handler> {
  const isSignedIn = typeof signedIn === "function" ? signedIn : () => signedIn;
  const user = appAdmin ? adminUser : subscriberUser;
  const status = tierOverride ? membershipStatusWithOverride : membershipStatus;
  const freePlan = { tier: "free", hasActiveSubscription: false, billingCadence: null };
  let isChangePending = pendingPlanChange;
  return {
    // better-auth client
    "GET /api/auth/get-session": () => (isSignedIn() ? { session, user } : null),
    "GET /api/auth/organization/list": () => (isSignedIn() ? [organization] : []),
    "GET /api/auth/organization/get-full-organization": () => (isSignedIn() ? organization : null),
    "GET /api/auth/organization/list-members": () => ({
      members: organization.members,
      total: organization.members.length,
    }),
    "GET /api/auth/organization/list-invitations": () => [],
    "GET /api/auth/organization/list-teams": () => [],
    "POST /api/auth/sign-in/magic-link": () => ({ status: true }),
    "GET /api/auth/admin/list-users": () => ({
      users,
      total: users.length,
      limit: users.length,
      offset: 0,
    }),

    // subscriptions and membership
    "GET /api/membership/status": () => ({
      ...status,
      data: {
        ...status.data,
        ...(subscriptionChanges === null ? freePlan : {}),
        isAppAdmin: appAdmin,
      },
    }),
    "GET /api/subscriptions/products": () => products,
    "GET /api/subscriptions": () => ({
      provider: "polar",
      subscriptions:
        subscriptionChanges === null ? [] : [{ ...subscription, ...subscriptionChanges }],
    }),
    "GET /api/subscriptions/plan-change/pending": () => ({
      pendingPlanChange: isChangePending ? pendingDowngrade : null,
    }),
    "DELETE /api/subscriptions/plan-change/pending": () => {
      isChangePending = false;
      return { provider: "polar", pendingPlanChangeCancellation: { kind: "canceled" } };
    },
    "POST /api/subscriptions/plan-change/preview": () => ({ planChangePreview }),
    "POST /api/subscriptions/plan-change/accept": () => ({
      planChangeAcceptance: { kind: "plan-change-acceptance", direction: "upgrade" },
    }),
    "GET /api/invitations/me": () => [],

    // Files
    "GET /api/files/storage": (url) =>
      storageUsage(url.searchParams.get("owner") === "user" ? "user" : "organization"),

    // App admin
    "GET /api/auth/admin/metrics": () => metrics,
    "GET /api/auth/admin/plans/sync-status": () => syncStatus,
    "GET /api/auth/admin/plan-changes/failed": () => failedPlanChanges,
  };
}

/** A request the mock has no fixture for. The audit fails on these so fixtures cannot silently rot. */
export type UnmockedRequest = `${Method} ${string}`;

/**
 * Answer every `/api/*` request of `page` from fixtures. No request reaches a network.
 * Pass `signedIn` as a function when the session starts or ends during the test.
 * The person is an App admin unless `appAdmin` is false: then, a subscriber who owns the organization.
 * Returns the list of requests that had no fixture (they get a 404).
 */
export async function mockApi(page: Page, options: MockOptions): Promise<UnmockedRequest[]> {
  const routes = buildRoutes(options);
  const unmocked: UnmockedRequest[] = [];

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      const key = `${request.method()} ${url.pathname}`;
      const handler = routes[key];

      if (!handler) {
        unmocked.push(key as UnmockedRequest);
        await route.fulfill({
          status: 404,
          headers: JSON_HEADERS,
          body: JSON.stringify({ message: `No E2E fixture for ${key}` }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify(handler(url)),
      });
    },
  );

  return unmocked;
}
