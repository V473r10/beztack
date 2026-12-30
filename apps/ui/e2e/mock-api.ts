import type { Page, Request, Route } from "@playwright/test";
import {
  adminTierOverridePreview,
  adminUser,
  backupCodes,
  expiredInvitationPreview,
  failedPlanChanges,
  membershipStatus,
  membershipStatusWithOverride,
  metrics,
  organization,
  pendingDowngrade,
  pendingInvitationPreview,
  planChangePreview,
  products,
  receivedInvitation,
  sentInvitations,
  session,
  storageUsage,
  subscriberUser,
  subscription,
  subscriptionReceipt,
  syncStatus,
  users,
} from "./fixtures";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type Handler = (url: URL, body: Record<string, unknown>) => unknown;

/** An answer that is not a 200, in better-auth's shape: the UI reads `code`. */
class ApiFailure {
  readonly status: number;
  readonly body: { code: string; message: string };

  constructor(status: number, code: string, message: string) {
    this.status = status;
    this.body = { code, message };
  }
}

/**
 * The organization's members, changed by the requests of one page. Like better-auth, a request
 * names a member by member id: any other id, a user id included, is an error.
 */
function memberRoutes(): Record<string, Handler> {
  let members = [...organization.members];
  const find = (id: unknown) => members.find((member) => member.id === id);
  const unknownMember = new ApiFailure(400, "MEMBER_NOT_FOUND", "Member not found");

  return {
    "GET /api/auth/organization/list-members": () => ({ members, total: members.length }),
    "POST /api/auth/organization/remove-member": (_url, { memberIdOrEmail }) => {
      const member = find(memberIdOrEmail);
      if (!member) {
        return unknownMember;
      }
      // The signed-in user is the only owner.
      if (member.role === "owner") {
        return new ApiFailure(
          400,
          "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
          "You cannot leave the organization as the only owner",
        );
      }
      members = members.filter(({ id }) => id !== member.id);
      return { member };
    },
    "POST /api/auth/organization/update-member-role": (_url, { memberId, role }) => {
      const member = find(memberId);
      if (!member) {
        return unknownMember;
      }
      if (member.role === "owner" && role !== "owner") {
        return new ApiFailure(
          400,
          "YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER",
          "You cannot leave the organization without an owner",
        );
      }
      const updated = { ...member, role: String(role) };
      members = members.map((other) => (other.id === member.id ? updated : other));
      return updated;
    },
  };
}

/** The invitations the organization sent, canceled by the requests of one page. */
function invitationRoutes(initial: typeof sentInvitations): Record<string, Handler> {
  let invitations = [...initial];

  return {
    "GET /api/auth/organization/list-invitations": () => invitations,
    "POST /api/auth/organization/cancel-invitation": (_url, { invitationId }) => {
      const invitation = invitations.find(({ id }) => id === invitationId);
      if (!invitation) {
        return new ApiFailure(400, "INVITATION_NOT_FOUND", "Invitation not found");
      }
      // Like better-auth, the invitation stays on the list, as canceled.
      const canceled = { ...invitation, status: "canceled" };
      invitations = invitations.map((other) => (other.id === canceled.id ? canceled : other));
      return canceled;
    },
  };
}

/** What the two-factor mock takes for a wrong password and a wrong code. Any other is right. */
export const WRONG_PASSWORD = "wrong-password";
export const WRONG_CODE = "000000";

/** Two-factor and profile requests of one page, which change the person its session returns. */
function accountRoutes(user: { name: string; twoFactorEnabled: boolean }): Record<string, Handler> {
  const wrongPassword = new ApiFailure(400, "INVALID_PASSWORD", "Invalid password");

  return {
    "POST /api/auth/two-factor/enable": (_url, { password }) =>
      password === WRONG_PASSWORD
        ? wrongPassword
        : {
            totpURI: "otpauth://totp/Beztack:ada@example.com?secret=JBSWY3DPEHPK3PXP",
            backupCodes,
          },
    "POST /api/auth/two-factor/verify-totp": (_url, { code }) => {
      if (code === WRONG_CODE) {
        return new ApiFailure(401, "INVALID_CODE", "Invalid code");
      }
      user.twoFactorEnabled = true;
      return { token: session.token, user };
    },
    "POST /api/auth/two-factor/disable": (_url, { password }) => {
      if (password === WRONG_PASSWORD) {
        return wrongPassword;
      }
      user.twoFactorEnabled = false;
      return { status: true };
    },
    "POST /api/auth/two-factor/generate-backup-codes": (_url, { password }) =>
      password === WRONG_PASSWORD ? wrongPassword : { status: true, backupCodes },
    "POST /api/auth/update-user": (_url, { name }) => {
      user.name = String(name);
      return { status: true };
    },
  };
}

const JSON_HEADERS = { "content-type": "application/json" };

/** Where the mocked checkout sends the visitor: a page of this app, never a provider's. */
export const CHECKOUT_PATH = "/auth/sign-in?paying=1";

/** A Subscription id the API has no Subscription for. */
export const UNKNOWN_SUBSCRIPTION_ID = "sub_unknown";

export type MockOptions = {
  signedIn: boolean | (() => boolean);
  tierOverride?: boolean;
  /** An App admin, or a subscriber who owns the organization. */
  appAdmin?: boolean;
  /** Changes to the Pro Subscription, or `null` for an organization on the Free plan. */
  subscription?: Partial<typeof subscription> | null;
  /** A Downgrade waits for the renewal, until the page cancels it. */
  pendingPlanChange?: boolean;
  /** The Payment provider's products do not load while this is true. */
  productsFail?: boolean | (() => boolean);
  /** The person already has two-factor on. */
  twoFactorEnabled?: boolean;
  /** Invitations the person received, or `"fail"` for a request that always fails. */
  receivedInvitations?: "none" | "one" | "fail";
  /** Invitations the organization sent: none, or one pending and one expired. */
  sentInvitations?: "none" | "some";
};

/** `METHOD /path` -> response body. Paths are matched exactly, query strings ignored. */
function buildRoutes({
  signedIn,
  tierOverride = false,
  appAdmin = true,
  subscription: subscriptionChanges = {},
  pendingPlanChange = false,
  productsFail = false,
  twoFactorEnabled = false,
  receivedInvitations = "none",
  sentInvitations: sent = "none",
}: MockOptions): Record<string, Handler> {
  const isSignedIn = typeof signedIn === "function" ? signedIn : () => signedIn;
  const user = { ...(appAdmin ? adminUser : subscriberUser), twoFactorEnabled };
  const status = tierOverride ? membershipStatusWithOverride : membershipStatus;
  const freePlan = { tier: "free", hasActiveSubscription: false, billingCadence: null };
  let isChangePending = pendingPlanChange;
  return {
    // better-auth client
    "GET /api/auth/get-session": () => (isSignedIn() ? { session, user } : null),
    "GET /api/auth/organization/list": () => (isSignedIn() ? [organization] : []),
    "GET /api/auth/organization/get-full-organization": () => (isSignedIn() ? organization : null),
    ...memberRoutes(),
    ...accountRoutes(user),
    ...invitationRoutes(sent === "some" ? sentInvitations : []),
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
    "GET /api/subscriptions/products": () =>
      (typeof productsFail === "function" ? productsFail() : productsFail)
        ? new ApiFailure(400, "PRODUCTS_FAILED", "Products failed")
        : products,
    "GET /api/subscriptions": () => ({
      provider: "polar",
      subscriptions:
        subscriptionChanges === null ? [] : [{ ...subscription, ...subscriptionChanges }],
    }),
    // One Subscription by id, as the return page of a Payment provider asks for it.
    [`GET /api/subscriptions/${subscription.id}`]: () => ({
      provider: "polar",
      subscription: { ...subscriptionReceipt, ...subscriptionChanges },
    }),
    [`GET /api/subscriptions/${UNKNOWN_SUBSCRIPTION_ID}`]: () =>
      new ApiFailure(404, "SUBSCRIPTION_NOT_FOUND", "Subscription not found"),
    "GET /api/subscriptions/plan-change/pending": () => ({
      pendingPlanChange: isChangePending ? pendingDowngrade : null,
    }),
    "DELETE /api/subscriptions/plan-change/pending": () => {
      isChangePending = false;
      return { provider: "polar", pendingPlanChangeCancellation: { kind: "canceled" } };
    },
    "POST /api/subscriptions/plan-change/preview": (_url, body) => {
      const cadence = body.targetBillingCadence === "yearly" ? "yearly" : "monthly";
      const preview = appAdmin ? adminTierOverridePreview : planChangePreview;
      return { planChangePreview: preview(String(body.targetTierId), cadence) };
    },
    "POST /api/subscriptions/checkout": (url) => ({ checkoutUrl: `${url.origin}${CHECKOUT_PATH}` }),
    "POST /api/subscriptions/plan-change/accept": () => ({
      planChangeAcceptance: { kind: "plan-change-acceptance", direction: "upgrade" },
    }),
    "GET /api/invitations/me": () =>
      receivedInvitations === "fail"
        ? new ApiFailure(500, "INTERNAL_SERVER_ERROR", "Internal server error")
        : receivedInvitations === "one"
          ? [receivedInvitation]
          : [],
    // The public preview of one invitation.
    [`GET /api/invitations/${pendingInvitationPreview.id}`]: () => pendingInvitationPreview,
    [`GET /api/invitations/${expiredInvitationPreview.id}`]: () => expiredInvitationPreview,

    // Files
    "GET /api/files/storage": (url) =>
      storageUsage(url.searchParams.get("owner") === "user" ? "user" : "organization"),

    // App admin
    "GET /api/auth/admin/metrics": () => metrics,
    "GET /api/auth/admin/plans/sync-status": () => syncStatus,
    "GET /api/auth/admin/plan-changes/failed": () => failedPlanChanges,
  };
}

/** The JSON body of a request, or `{}`: GETs and file uploads have none. */
function readBody(request: Request): Record<string, unknown> {
  try {
    return (request.postDataJSON() as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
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

      const answer = handler(url, readBody(request));
      const failure = answer instanceof ApiFailure ? answer : null;
      await route.fulfill({
        status: failure?.status ?? 200,
        headers: JSON_HEADERS,
        body: JSON.stringify(failure ? failure.body : answer),
      });
    },
  );

  return unmocked;
}
