import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { VITE_DEFAULT_CURRENCY: "USD" } }));
vi.mock("@/lib/format", () => ({
  formatPrice: (amount: number, currency: string) => `${currency} ${amount}`,
}));

import { DiffTable } from "./components/diff-table";
import { SyncedPlanCard } from "./components/synced-plan-card";
import { PlanSyncScreen } from "./plan-sync-screen";
import type { DbPlan, SyncedPlanView } from "./types";

const PLAN: DbPlan = {
  id: "plan_1",
  provider: "polar",
  providerPlanId: null,
  canonicalTierId: "pro",
  displayName: "Pro",
  description: null,
  features: [],
  limits: {},
  permissions: [],
  price: 2900,
  currency: "USD",
  interval: "month",
  intervalCount: 1,
  displayOrder: 2,
  highlighted: false,
  soon: false,
  visible: true,
  status: "active",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

/** Rendered attribute of a disabled button; the class list also holds the `disabled:` variant. */
const DISABLED = 'disabled=""';

function withQueryClient(node: React.ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>,
  );
}

/** The opening tag of the first button whose label contains `label`. */
function buttonTag(html: string, label: string): string {
  const match = html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}`, "s"));
  if (!match) {
    throw new Error(`No button labelled "${label}" in: ${html}`);
  }
  return match[0].slice(0, match[0].indexOf(">") + 1);
}

describe("Plan Sync pushes prices to the payment provider", () => {
  it("enables Push to Provider on a local-only plan and shows its price from minor units", () => {
    const view: SyncedPlanView = {
      localPlan: PLAN,
      remoteProduct: null,
      syncStatus: "local-only",
      diffs: [],
      saleBlocker: "unlinked",
      remoteTier: null,
    };

    const html = withQueryClient(
      <SyncedPlanCard
        isEditing={false}
        onCancelEdit={() => {}}
        onStartEdit={() => {}}
        tiers={[{ id: "pro", name: "Pro" }]}
        view={view}
      />,
    );

    expect(buttonTag(html, "Push to Provider")).not.toContain(DISABLED);
    expect(html).toContain("no product of the payment provider is linked to it");
    expect(html).toContain("USD 2900"); // formatPrice(minor units, currency), stubbed above
  });

  it("enables Keep Local, which pushes, and Keep Remote, which pulls", () => {
    const html = withQueryClient(
      <DiffTable
        diffs={[{ field: "price", localValue: 2900, remoteValue: 2900 }]}
        planId="plan_1"
      />,
    );

    expect(buttonTag(html, "Keep Local")).not.toContain(DISABLED);
    expect(buttonTag(html, "Keep Remote")).not.toContain(DISABLED);
  });

  it("enables Create Plan and shows no warning about disabled pushes", () => {
    const html = withQueryClient(<PlanSyncScreen />);

    expect(html).not.toContain("Pushing prices to the payment provider is disabled");
    expect(buttonTag(html, "Create Plan")).not.toContain(DISABLED);
  });
});

describe("Plan Sync imports a product with a tier", () => {
  function remoteOnly(remoteTier: string | null): SyncedPlanView {
    return {
      localPlan: null,
      remoteProduct: {
        id: "prod_1",
        name: "Pro - Monthly",
        type: "plan",
        price: { amount: 2900, currency: "USD" },
        interval: "month",
        intervalCount: 1,
      },
      syncStatus: "remote-only",
      diffs: [],
      saleBlocker: "not_imported",
      remoteTier,
    };
  }

  const card = (view: SyncedPlanView) =>
    withQueryClient(
      <SyncedPlanCard
        isEditing={false}
        onCancelEdit={() => {}}
        onStartEdit={() => {}}
        tiers={[{ id: "pro", name: "Pro" }]}
        view={view}
      />,
    );

  it("waits for the App admin to choose one when the product names none", () => {
    const html = card(remoteOnly(null));

    expect(buttonTag(html, "Import to DB")).toContain(DISABLED);
    expect(html).toContain("Choose the tier");
    expect(html).toContain("import it to sell it");
  });

  it("is ready when the product names its tier", () => {
    expect(buttonTag(card(remoteOnly("pro")), "Import to DB")).not.toContain(DISABLED);
  });

  it("offers to correct the tier of a plan that is out of sync", () => {
    const html = card({
      ...remoteOnly(null),
      localPlan: { ...PLAN, providerPlanId: "prod_1", canonicalTierId: "custom" },
      syncStatus: "out-of-sync",
      diffs: [{ field: "price", localValue: 1, remoteValue: 2 }],
      saleBlocker: "tier_grants_nothing",
    });

    expect(buttonTag(html, "Save tier")).toContain(DISABLED);
    expect(html).toContain("its tier gives buyers nothing");
  });
});
