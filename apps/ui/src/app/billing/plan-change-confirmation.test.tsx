// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MembershipProvider } from "@/contexts/membership-context";
import { testI18n } from "@/test/translator";
import Billing from "./billing";
import CheckoutConfirm from "./checkout-confirm";

const PREVIEW = "POST /api/subscriptions/plan-change/preview";
const ACCEPT = "POST /api/subscriptions/plan-change/accept";
const CHECKOUT = "POST /api/subscriptions/checkout";

const mocks = vi.hoisted(() => ({
  redirectToExternalUrl: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  session: { user: { id: "user_1" } },
  organization: { id: "org_1" },
}));
vi.mock("@/env", () => ({
  env: {
    VITE_API_URL: "https://api.example.test",
    VITE_DEFAULT_CURRENCY: "USD",
    VITE_DEFAULT_LOCALE: "en-US",
    VITE_PAYMENT_PROVIDER: "polar",
    VITE_SUBSCRIPTION_MODE: "organization",
  },
}));
vi.mock("@/hooks/use-organizations", () => ({
  useActiveOrganization: () => ({ data: mocks.organization, failureCount: 0, isFetched: true }),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: mocks.session }) },
}));
vi.mock("@/lib/browser-navigation", () => ({
  redirectToExternalUrl: mocks.redirectToExternalUrl,
}));
vi.mock("@/components/organizations/create-organization-dialog", () => ({
  CreateOrganizationDialog: () => null,
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));

const TIERS = [
  { id: "basic", monthly: 900, order: 1 },
  { id: "pro", monthly: 2900, order: 2 },
  { id: "ultimate", monthly: 9900, order: 3 },
];

function plan(tierId: string, cadence: string) {
  const monthly = TIERS.find((tier) => tier.id === tierId)?.monthly ?? 0;
  return {
    id: `plan_${tierId}_${cadence}`,
    canonicalTierId: tierId,
    billingCadence: cadence,
    price: { amount: cadence === "yearly" ? monthly * 10 : monthly, currency: "USD" },
  };
}

type World = {
  status: Record<string, unknown>;
  acceptance: Record<string, unknown>;
  acceptStatus: number;
  acceptErrorCode?: string;
  /** What Pro -> Ultimate leaves to pay; the server decides it. */
  upgradeCredit: number;
  upgradesClosed: boolean;
};
let world: World;
let requests: { key: string; body: Record<string, unknown> }[];

function sent(key: string) {
  return requests.filter((request) => request.key === key).map(({ body }) => body);
}

/** The server's preview of a change from Pro, or an App admin's Admin tier override. */
function preview(body: Record<string, unknown>) {
  const targetPlan = plan(String(body.targetTierId), String(body.targetBillingCadence));
  if (world.status.isAppAdmin) {
    return {
      kind: "admin-tier-override-preview",
      targetPlan,
      effectiveTiming: "immediately",
      paymentDue: null,
    };
  }
  const isUpgrade = body.targetTierId === "ultimate";
  const credit = isUpgrade ? world.upgradeCredit : 0;
  return {
    kind: "plan-change-preview",
    direction: isUpgrade ? "upgrade" : "downgrade",
    currentPlan: plan("pro", "monthly"),
    targetPlan,
    effectiveAt: "2026-12-01T12:00:00.000Z",
    effectiveTiming: isUpgrade ? "after_first_payment" : "next_renewal",
    currentPeriod: { daysRemaining: 15, totalDays: 30 },
    firstPayment: {
      amount: targetPlan.price.amount - credit,
      credit,
      currency: "USD",
      fullAmount: targetPlan.price.amount,
    },
  };
}

async function respond(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const key = `${init?.method ?? "GET"} ${url.pathname}`;
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  requests.push({ key, body });
  const routes: Record<string, unknown> = {
    "GET /api/membership/status": { success: true, data: world.status },
    "GET /api/subscriptions": {
      provider: "polar",
      subscriptions: world.status.hasActiveSubscription
        ? [{ id: "sub_1", status: "active", productId: "prod_pro_month", metadata: {} }]
        : [],
    },
    "GET /api/subscriptions/plan-change/pending": { pendingPlanChange: null },
    "GET /api/files/storage": { usedBytes: 0, quotaBytes: 100, contributions: [] },
    "GET /api/subscriptions/products": {
      provider: "polar",
      products: TIERS.flatMap((tier) =>
        (["month", "year"] as const).map((interval) => ({
          id: `prod_${tier.id}_${interval}`,
          name: tier.id,
          description: tier.id,
          price: {
            amount: interval === "year" ? tier.monthly * 10 : tier.monthly,
            currency: "USD",
          },
          interval,
          intervalCount: 1,
          metadata: {
            tier: tier.id,
            planId: tier.id,
            displayOrder: tier.order,
            features: [],
            limits: {},
          },
        })),
      ),
    },
    [PREVIEW]: { planChangePreview: preview(body) },
    [ACCEPT]: { planChangeAcceptance: world.acceptance },
    [CHECKOUT]: { checkoutUrl: "https://checkout.example.test/c/1" },
  };
  if (key === PREVIEW && world.upgradesClosed && body.targetTierId === "ultimate") {
    return refusal(409, "Upgrades are closed", "upgrade_unavailable");
  }
  const status = key === ACCEPT ? world.acceptStatus : 200;
  if (!(key in routes)) {
    throw new Error(`No answer for ${key}`);
  }
  if (status !== 200) {
    return refusal(status, "Declined", world.acceptErrorCode);
  }
  return new Response(JSON.stringify(routes[key]), {
    headers: { "content-type": "application/json" },
  });
}

function refusal(status: number, message: string, code?: string): Response {
  return new Response(JSON.stringify({ message, data: code ? { code } : undefined }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
  world = {
    status: {
      userId: "user_1",
      tier: "pro",
      hasActiveSubscription: true,
      benefits: [],
      organizationId: "org_1",
      isAppAdmin: false,
      organizationRole: "owner",
      canManageBilling: true,
      billingCadence: "monthly",
      paymentCapabilities: { cadenceChange: true },
    },
    acceptance: { kind: "plan-change-acceptance", direction: "upgrade" },
    acceptStatus: 200,
    upgradeCredit: 1450,
    upgradesClosed: false,
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(respond));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function buttons(label: string): HTMLButtonElement[] {
  return [...document.querySelectorAll("button")].filter(
    (button) => button.textContent?.trim() === label,
  );
}

/** Waits for one enabled button with this label (the last one, inside the topmost dialog). */
async function enabledButton(label: string): Promise<HTMLButtonElement> {
  await act(async () =>
    vi.waitFor(() => {
      expect(buttons(label).at(-1)?.disabled).toBe(false);
    }),
  );
  return buttons(label).at(-1) as HTMLButtonElement;
}

async function click(label: string) {
  const button = await enabledButton(label);
  await act(async () => button.click());
}

async function open(page: ReactNode, url: string) {
  const i18n = await testI18n("en");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[url]}>
            <MembershipProvider>{page}</MembershipProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
}

/** Picks a plan on each page that offers one, the way a visitor does. */
const PAGES = [
  {
    path: "/billing",
    async choose(_tierId: string, label: string) {
      await open(<Billing />, "/billing");
      await click("Change Plan");
      await click(label);
    },
    async reopen(label: string) {
      await click("Change Plan");
      await click(label);
    },
  },
  {
    path: "/checkout-confirm",
    async choose(tierId: string) {
      await open(<CheckoutConfirm />, `/checkout-confirm?tier=${tierId}&billingPeriod=monthly`);
      await click("Continue to checkout");
    },
    async reopen(_label: string) {
      await click("Continue to checkout");
    },
  },
];

describe.each(PAGES)("changing plan from $path", ({ choose, reopen }) => {
  it("shows a subscriber the server's price and accepts nothing until they confirm", async () => {
    await choose("ultimate", "Upgrade");
    expect(sent(ACCEPT)).toEqual([]);

    await enabledButton("Confirm Upgrade");
    expect(document.body.textContent).toContain("$84.50");
    expect(sent(PREVIEW)).toHaveLength(1);
    expect(sent(ACCEPT)).toEqual([]);
    expect(sent(CHECKOUT)).toEqual([]);

    await click("Confirm Upgrade");

    expect(sent(ACCEPT)).toEqual([
      {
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
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("Plan change accepted successfully!");
    expect(mocks.redirectToExternalUrl).not.toHaveBeenCalled();
  });

  it("accepts nothing when the subscriber cancels", async () => {
    await choose("ultimate", "Upgrade");
    await click("Cancel");

    expect(sent(PREVIEW)).toHaveLength(1);
    expect(sent(ACCEPT)).toEqual([]);
  });

  it("accepts a Downgrade only once its checkbox is ticked", async () => {
    world.acceptance = { kind: "plan-change-acceptance", direction: "downgrade" };
    await choose("basic", "Downgrade");
    await click("Continue");

    const confirm = buttons("Confirm Downgrade").at(-1);
    expect(confirm?.disabled).toBe(true);
    await act(async () => confirm?.click());
    expect(sent(ACCEPT)).toEqual([]);

    await act(async () => document.querySelector<HTMLButtonElement>("#confirm-downgrade")?.click());
    await click("Confirm Downgrade");

    expect(sent(ACCEPT)).toHaveLength(1);
  });

  it("starts over from the preview after a Downgrade is dismissed with Escape", async () => {
    await choose("basic", "Downgrade");
    await click("Continue");
    await act(async () => document.querySelector<HTMLButtonElement>("#confirm-downgrade")?.click());
    await act(async () =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(document.querySelector("[role=dialog], [role=alertdialog]")).toBeNull();

    await reopen("Downgrade");
    await click("Continue");

    expect(buttons("Confirm Downgrade").at(-1)?.disabled).toBe(true);
    expect(sent(ACCEPT)).toEqual([]);
  });

  it("sends an Upgrade with a pending first Payment to its payment page, without calling it done", async () => {
    world.acceptance = {
      kind: "plan-change-acceptance",
      direction: "upgrade",
      firstPayment: { status: "pending" },
      membershipMoved: false,
      redirectUrl: "https://pay.example.test/preapproval/1",
    };
    await choose("ultimate", "Upgrade");
    await click("Confirm Upgrade");

    expect(mocks.redirectToExternalUrl).toHaveBeenCalledExactlyOnceWith(
      "https://pay.example.test/preapproval/1",
    );
    expect(mocks.toast.success).toHaveBeenCalledExactlyOnceWith("Redirecting to checkout...");
  });

  it("shows the new price to review when it changed since the preview", async () => {
    await choose("ultimate", "Upgrade");
    await enabledButton("Confirm Upgrade");
    world.acceptStatus = 409;
    world.acceptErrorCode = "price_changed";
    world.upgradeCredit = 900;
    await click("Confirm Upgrade");

    await act(async () =>
      vi.waitFor(() => {
        expect(document.body.textContent).toContain("$90.00");
      }),
    );
    expect(mocks.toast.error).toHaveBeenCalledWith(
      "The price changed, so your plan was not changed. Review the new price and confirm again.",
    );
    expect(document.body.textContent).not.toContain("$84.50");
    expect(sent(PREVIEW)).toHaveLength(2);
    expect(sent(ACCEPT)).toHaveLength(1);

    world.acceptStatus = 200;
    await click("Confirm Upgrade");
    expect(sent(ACCEPT)[1]).toMatchObject({ confirmedPrice: { amount: 9000 } });
  });

  it("says Upgrades are not available yet, and offers nothing to confirm", async () => {
    world.upgradesClosed = true;
    await choose("ultimate", "Upgrade");

    await act(async () =>
      vi.waitFor(() => {
        expect(document.querySelector("[role=dialog] [role=alert]")?.textContent).toBe(
          "Changing to a higher plan isn't available yet. Your current plan stays as it is.",
        );
      }),
    );
    expect(buttons("Confirm Upgrade").at(-1)?.disabled).toBe(true);
    expect(sent(ACCEPT)).toEqual([]);
  });

  it("says why when the acceptance fails", async () => {
    world.acceptStatus = 409;
    await choose("ultimate", "Upgrade");
    await click("Confirm Upgrade");

    expect(sent(ACCEPT)).toHaveLength(1);
    expect(mocks.toast.error).toHaveBeenCalledWith("Declined");
    expect(mocks.redirectToExternalUrl).not.toHaveBeenCalled();
  });

  it("applies an App admin's Admin tier override after its preview, with no checkout", async () => {
    world.status = { ...world.status, hasActiveSubscription: false, isAppAdmin: true };
    world.acceptance = { kind: "admin-tier-override", changed: true };
    await choose("ultimate", "Upgrade");

    await enabledButton("Confirm Upgrade");
    expect(document.body.textContent).toContain("No payment is charged");
    expect(sent(ACCEPT)).toEqual([]);

    await click("Confirm Upgrade");

    expect(sent(ACCEPT)).toHaveLength(1);
    expect(sent(CHECKOUT)).toEqual([]);
    expect(mocks.toast.success).toHaveBeenCalledWith("Admin tier override applied.");
  });

  it("sends someone without a Subscription straight to checkout", async () => {
    world.status = { ...world.status, hasActiveSubscription: false, tier: "basic" };
    await choose("ultimate", "Subscribe");

    expect(sent(CHECKOUT)).toEqual([
      expect.objectContaining({ billingPeriod: "monthly", productId: "prod_ultimate_month" }),
    ]);
    expect(sent(PREVIEW)).toEqual([]);
    expect(sent(ACCEPT)).toEqual([]);
    expect(mocks.redirectToExternalUrl).toHaveBeenCalledWith("https://checkout.example.test/c/1");
  });
});
