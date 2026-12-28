import { ArrowUpRight, CreditCard, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import type { Subscription } from "@/contexts/membership-context";
import { planStatusOf, subscriptionBehindPlan, tierName } from "@/lib/current-plan";
import { formatPrice } from "@/lib/format";
import type { MembershipTier, MembershipTierConfig } from "@/types/membership";
import { type PlanChangeDate, PlanPeriodEnd, PlanStatusBadge } from "./plan-status";

type Cadence = "monthly" | "yearly";

type CurrentPlanTileProps = {
  tier: MembershipTier;
  tierConfig: MembershipTierConfig;
  subscriptions: Subscription[];
  billingCadence: Cadence | null;
  hasAdminOverride: boolean;
  pendingPlanChange?: PlanChangeDate | null;
  isLoading: boolean;
  onManageBilling: () => void;
  onChangePlan: () => void;
};

type PlanPriceProps = { amount: number; currency?: string; cadence: Cadence };

function PlanPrice({ amount, currency, cadence }: PlanPriceProps) {
  const { t } = useTranslation();
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-display font-black text-4xl tabular-nums leading-none">
        {formatPrice(amount, currency)}
      </span>
      <span className="text-muted-foreground text-sm">
        {"/ "}
        {t(`billing.cadenceUnit.${cadence}`)}
      </span>
    </p>
  );
}

/** The Current plan at a glance: name, status, price and the date that matters. */
export function CurrentPlanTile({
  tier,
  tierConfig,
  subscriptions,
  billingCadence,
  hasAdminOverride,
  pendingPlanChange,
  isLoading,
  onManageBilling,
  onChangePlan,
}: CurrentPlanTileProps) {
  const { t } = useTranslation();
  const isFree = tier === "free";
  const subscription = subscriptionBehindPlan(subscriptions, isFree);
  const status = planStatusOf({ isFree, hasAdminOverride, subscription });
  // An Admin tier override is not paid for, so its tier's price is not what anyone pays.
  const showsPrice = !(isFree || hasAdminOverride);
  const price = showsPrice && billingCadence ? tierConfig.price[billingCadence] : 0;

  return (
    <Card className="lg:col-span-2" variant="tile">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-sm">{t("billing.dashboard.currentPlan")}</h2>
        <PlanStatusBadge status={status} />
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="wrap-anywhere font-display font-black text-5xl leading-none">
          {tierName(t, tier, tierConfig.name)}
        </p>
        {billingCadence && price > 0 ? (
          <PlanPrice amount={price} cadence={billingCadence} currency={tierConfig.currency} />
        ) : null}
        {hasAdminOverride ? (
          <p className="text-muted-foreground text-sm">{t("adminOverride.unchanged")}</p>
        ) : null}
        {!hasAdminOverride && subscription ? (
          <PlanPeriodEnd
            pendingPlanChange={pendingPlanChange}
            status={status}
            subscription={subscription}
          />
        ) : null}
        {status === "free" ? (
          <p className="text-muted-foreground text-sm">{t("home.plan.freeDescription")}</p>
        ) : null}
      </CardContent>

      <CardFooter className="mt-auto flex-wrap gap-2">
        <Button disabled={isLoading} onClick={onManageBilling} variant="outline">
          <CreditCard aria-hidden="true" />
          {t("billing.dashboard.manageBilling")}
          <ExternalLink aria-hidden="true" />
        </Button>
        <Button disabled={isLoading} onClick={onChangePlan}>
          <ArrowUpRight aria-hidden="true" />
          {t("billing.dashboard.changePlan")}
        </Button>
      </CardFooter>
    </Card>
  );
}
