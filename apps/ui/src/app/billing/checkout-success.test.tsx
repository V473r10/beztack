import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
vi.mock("@/contexts/membership-context", () => ({ useMembership: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));

import { renderInLanguage } from "@/test/render-in-language";
import type { MembershipTierConfig } from "@/types/membership";
import { CheckoutSuccessView } from "./checkout-success";

const PRO: MembershipTierConfig = {
  id: "pro",
  name: "Pro",
  description: "For teams",
  price: { monthly: 2900, yearly: 29_000 },
  currency: "USD",
  features: ["priority_support", "made_up_feature"],
  limits: { users: 10, projects: -1 },
  permissions: [],
};

type Props = Parameters<typeof CheckoutSuccessView>[0];

function render(props: Partial<Props> = {}, language: "en" | "es" = "en"): string {
  return renderInLanguage(
    language,
    <CheckoutSuccessView
      activeSubscription={null}
      adminTierOverride={null}
      billingCadence="yearly"
      currentTier="pro"
      isLoading={false}
      isTierUnknown={false}
      onGoHome={vi.fn()}
      onGoToBilling={vi.fn()}
      organizationId={null}
      sessionId={null}
      tierConfig={PRO}
      {...props}
    />,
  );
}

const count = (html: string, text: string) => html.split(text).length - 1;

describe("checkout success", () => {
  it("shows a loading state, and says nothing about the plan, until the Membership loads", () => {
    const html = render({ isLoading: true, currentTier: "free", tierConfig: null });

    expect(html).toContain("Loading your plan");
    expect(count(html, "<h1")).toBe(1);
    expect(html).not.toContain("Payment Successful");
    expect(html).not.toContain("can&#x27;t see");
  });

  it("names the Membership's plan and its price for the Billing cadence", () => {
    const html = render();

    expect(html).toContain("Welcome to your new Pro plan");
    expect(html).toContain("$290.00");
    expect(html).toContain("/ year");
    expect(html).not.toContain("$29.00");
  });

  it("shows no price with an Admin tier override, which nobody pays", () => {
    const html = render({
      adminTierOverride: {
        target: { type: "organization", id: "org_1" },
        tier: "pro",
        billingCadence: "yearly",
        realSubscriptionsUnchanged: true,
      },
    });

    expect(html).not.toContain("$290.00");
  });

  it("translates the features and shows them and the limits once", () => {
    const html = render({}, "es");

    expect(count(html, "Soporte prioritario")).toBe(1);
    expect(count(html, "Miembros del equipo")).toBe(1);
    expect(html).not.toContain("priority_support");
  });

  it("shows a feature with no translation as words, never as its raw key", () => {
    const html = render();

    expect(html).toContain("Made up feature");
    expect(html).not.toContain("made_up_feature");
  });

  it.each<[string, Partial<Props>]>([
    ["is still Free", { currentTier: "free" }],
    ["could not be loaded", { isTierUnknown: true, tierConfig: null }],
  ])("does not say that a plan is active while the Membership %s", (_case, props) => {
    const html = render({ ...props, sessionId: "cs_1", organizationId: "org_1" });

    expect(html).toContain("We can&#x27;t see your new plan yet");
    expect(html).not.toContain("Payment Successful");
    expect(html).not.toContain("is now active");
    expect(html).toContain("cs_1");
    expect(html).toContain("org_1");
  });
});
