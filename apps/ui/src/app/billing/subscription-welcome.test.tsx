import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

import type { SubscriptionDetails } from "@/hooks/use-subscription-details";
import { renderInLanguage } from "@/test/render-in-language";
import { SubscriptionWelcomeView } from "./subscription-welcome";

const SUBSCRIPTION: SubscriptionDetails = {
  id: "sub_1",
  status: "active",
  plan: { name: "Pro" },
  price: { amount: 2900, currency: "USD", frequency: 1, frequencyType: "months" },
  dates: { nextPayment: new Date("2099-12-01T12:00:00.000Z") },
  paymentMethod: "credit_card",
};

type Props = Parameters<typeof SubscriptionWelcomeView>[0];

function render(props: Partial<Props> = {}, language: "en" | "es" = "en"): string {
  return renderInLanguage(
    language,
    <SubscriptionWelcomeView
      error={null}
      hasId
      isLoading={false}
      isSignedIn
      onGoHome={vi.fn()}
      onGoToBilling={vi.fn()}
      onRetry={vi.fn()}
      onSignIn={vi.fn()}
      subscription={SUBSCRIPTION}
      userName="Ada Lovelace"
      {...props}
    />,
  );
}

const withStatus = (status: SubscriptionDetails["status"]) => ({
  subscription: { ...SUBSCRIPTION, status },
});

describe("subscription welcome", () => {
  it.each(["active", "trialing"] as const)("welcomes the person when it is %s", (status) => {
    const html = render(withStatus(status));

    expect(html).toContain("Welcome, Ada!");
    expect(html).toContain("Your subscription is now active");
  });

  it.each([
    ["pending", "Pending"],
    ["past_due", "Payment overdue"],
    ["unpaid", "Unpaid"],
    ["paused", "Paused"],
    ["inactive", "Inactive"],
    ["canceled", "Canceled"],
  ] as const)("shows the status, and no welcome, when it is %s", (status, label) => {
    const html = render(withStatus(status));

    expect(html).toContain(`Current status: ${label}.`);
    expect(html).not.toContain("Welcome");
    expect(html).not.toContain("is now active");
    expect(html).not.toContain("Renews on");
  });

  it("explains only a pending Subscription as a payment on its way", () => {
    expect(render(withStatus("pending"), "es")).toContain("Si acabás de pagar");
    expect(render(withStatus("canceled"), "es")).not.toContain("Si acabás de pagar");
  });

  it.each<[string, Partial<Props>]>([
    ["without an id", { hasId: false, subscription: undefined }],
    ["while loading", { isLoading: true, subscription: undefined }],
    ["not found", { error: new Error("SUBSCRIPTION_NOT_FOUND"), subscription: undefined }],
    ["with no access", { error: new Error("SUBSCRIPTION_ACCESS_DENIED"), subscription: undefined }],
    ["offline", { error: new Error("SUBSCRIPTION_FETCH_ERROR"), subscription: undefined }],
    ["with another error", { error: new Error("boom"), subscription: undefined }],
    ["ready", {}],
    ["ready, signed out", { isSignedIn: false, userName: undefined }],
  ])("has exactly one h1 %s", (_case, props) => {
    expect(render(props).split("<h1")).toHaveLength(2);
  });

  it("offers a retry only when the server could not be reached", () => {
    const failed = (code: string) => render({ error: new Error(code), subscription: undefined });

    expect(failed("SUBSCRIPTION_FETCH_ERROR")).toContain("Try again");
    expect(failed("SUBSCRIPTION_NOT_FOUND")).not.toContain("Try again");
  });
});
