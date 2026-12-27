import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({
  env: { VITE_DEFAULT_CURRENCY: "USD", VITE_DEFAULT_LOCALE: "en-US" },
}));
// The upgrade dialog loads the catalog; this test is about the dashboard's own text.
vi.mock("./upgrade-dialog", () => ({ UpgradeDialog: () => null }));

import type { Subscription } from "@/contexts/membership-context";
import { renderInLanguage } from "@/test/render-in-language";
import type { MembershipTierConfig } from "@/types/membership";
import { BillingDashboard, type BillingDashboardProps, OrderHistory } from "./billing-dashboard";
import { UsageMetrics } from "./usage-metrics";

const TIER_CONFIG = {
  id: "pro",
  name: "Pro",
  currency: "USD",
  price: { monthly: 2900, yearly: 29_000 },
  limits: { users: 10, storageBytes: 100 * 1024 ** 3 },
} as unknown as MembershipTierConfig;

const FUTURE = new Date("2099-03-05T12:00:00Z");

function subscription(changes: Record<string, unknown> = {}): Subscription {
  return {
    id: "sub_1",
    status: "active",
    productId: "prod_1",
    currentPeriodEnd: FUTURE,
    ...changes,
  } as Subscription;
}

function dashboard(
  language: "en" | "es",
  subscriptions: Subscription[] = [],
  props: Partial<BillingDashboardProps> = {},
) {
  return renderInLanguage(
    language,
    <BillingDashboard
      currentTier="pro"
      orders={[]}
      subscriptions={subscriptions}
      tierConfig={TIER_CONFIG}
      {...props}
    />,
  );
}

describe("BillingDashboard in Spanish", () => {
  it("shows the plan card and the tabs in Spanish", () => {
    const html = dashboard("es");

    expect(html).toContain("Plan actual");
    expect(html).toContain("Sin suscripción activa");
    expect(html).toContain("Administrar facturación");
    expect(html).toContain("Cambiar de plan");
    expect(html).toContain("Pedidos");
  });

  it("keeps English text for English", () => {
    const html = dashboard("en");

    expect(html).toContain("Current Plan");
    expect(html).toContain("No active subscription");
    expect(html).toContain("Usage Metrics");
  });

  it("writes the tier and the usage metrics in Spanish", () => {
    const html = renderInLanguage(
      "es",
      <UsageMetrics meters={[]} onUpgrade={() => undefined} tierConfig={TIER_CONFIG} />,
    );

    expect(html).toContain("Métricas de uso");
    expect(html).toContain("Uso actual de tu plan Pro");
    expect(html).toContain("Miembros del equipo");
    expect(html).toContain("Almacenamiento");
    // No meter counts the members, so there is no "0% usado" to show.
    expect(html).toContain("Sin medición");
    expect(html).not.toContain("% usado");
  });

  it("shows the Files storage usage against the Storage quota", () => {
    const html = renderInLanguage(
      "en",
      <UsageMetrics
        storageUsage={{ usedBytes: 1.5 * 1024 ** 3, quotaBytes: 2 * 1024 ** 3 }}
        tierConfig={TIER_CONFIG}
      />,
    );

    expect(html).toContain("1.5 GB");
    expect(html).toContain("2 GB");
    expect(html).toContain("75% used");
    expect(html).not.toContain("100 GB");
  });

  it("shows an unlimited Storage quota as infinite", () => {
    const html = renderInLanguage(
      "en",
      <UsageMetrics
        storageUsage={{ usedBytes: 1024, quotaBytes: null }}
        tierConfig={{ ...TIER_CONFIG, limits: { storageBytes: 100 } }}
      />,
    );

    expect(html).toContain("1 kB");
    expect(html).toContain("∞");
    expect(html).not.toContain("% used");
  });

  it("shows no storage usage it does not know yet", () => {
    const html = renderInLanguage(
      "en",
      <UsageMetrics tierConfig={{ ...TIER_CONFIG, limits: { storageBytes: 1024 } }} />,
    );

    expect(html).toContain("—");
    expect(html).not.toContain("% used");
  });

  it("formats an order in its own currency, not the project's", () => {
    const html = renderInLanguage(
      "en",
      <OrderHistory
        orders={[
          { id: "ord_1", status: "paid", totalAmount: 450_000, currency: "UYU" },
          { id: "ord_2", status: "paid", totalAmount: 900, currency: "JPY" },
        ]}
      />,
    );

    // The project default is USD: "$4,500.00" would be the wrong currency.
    expect(html).toMatch(/UYU\s4,500\.00|\$U\s?4,500\.00/);
    expect(html).toContain("¥900");
  });
});

describe("Current plan tile", () => {
  it("writes the plan, its status, price and date in Spanish", () => {
    const html = dashboard("es", [subscription()], {
      billingCadence: "monthly",
      currentTier: "basic",
    });

    expect(html).toContain("Básico");
    expect(html).toContain("Activo");
    expect(html).toContain("29.00");
    expect(html).toContain("/ mes");
    expect(html).toContain("Se renueva el");
    expect(html).not.toContain("Renews");
  });

  // The tile and the Subscriptions tab, open by default, both say it.
  it.each([
    [{ status: "active" }, "Active", "Renews on March 5, 2099"],
    [{ status: "trialing" }, "Trial", "Trial ends on March 5, 2099"],
    [{ cancelAtPeriodEnd: true }, "Canceling", "Ends on March 5, 2099"],
    [{ status: "canceled" }, "Canceled, still active", "You keep access until March 5, 2099"],
    [
      { status: "canceled", currentPeriodEnd: "2020-01-02T12:00:00Z" },
      "Canceled",
      "The last period ended on January 2, 2020",
    ],
    [{ status: "past_due" }, "Payment overdue", "The current period ends on March 5, 2099"],
    [{ status: "paused" }, "Paused", "The current period ends on March 5, 2099"],
    [{ status: "pending" }, "Pending", "The current period ends on March 5, 2099"],
    [{ status: "inactive" }, "Inactive", "The current period ends on March 5, 2099"],
    [{ status: "on_hold" }, "Unknown status", "The current period ends on March 5, 2099"],
  ])("says what is true for %o", (changes, status, date) => {
    const html = dashboard("en", [subscription(changes)]);

    expect(html.split(`${status}</span>`)).toHaveLength(3);
    expect(html.split(date)).toHaveLength(3);
    if (date.startsWith("Renews")) {
      return;
    }
    expect(html).not.toContain("Renews");
  });

  it("shows no price while an Admin tier override sets the tier", () => {
    const props = { billingCadence: "monthly" } as const;

    expect(dashboard("en", [], props)).toContain("$29.00");
    const overridden = dashboard("en", [subscription()], { ...props, hasAdminOverride: true });
    expect(overridden).toContain("Set by an admin");
    expect(overridden).toContain("Real subscriptions are unchanged.");
    expect(overridden).not.toContain("$29.00");
  });

  it("shows no price and no renewal on the Free plan", () => {
    const html = dashboard("en", [], { billingCadence: "monthly", currentTier: "free" });

    expect(html).toContain("No subscription");
    expect(html).not.toContain("$");
    expect(html).not.toContain("Renews");
  });
});
