import { ArrowDown, ArrowUp, Check, Infinity as InfinityIcon, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import type { PlanChangeType } from "@/contexts/membership-context";
import type { PricingTier } from "@/types/pricing";
import { formatLimit, formatPrice } from "@/lib/format";
import { resolvePricingAction } from "./pricing-actions";

export type PricingCardProps = {
  tier: PricingTier;
  billingPeriod: "monthly" | "yearly";
  currentTier?: string;
  changeType?: PlanChangeType;
  hasActiveSubscription?: boolean;
  /** Whether the visitor has an account; the Free plan leads them to sign-up or to the app. */
  isSignedIn?: boolean;
  isPopular?: boolean;
  onSelect?: (tierId: string) => void;
  onPlanChange?: (tier: PricingTier) => void;
  isLoading?: boolean;
  disabled?: boolean;
};

const UNLIMITED = -1;

export function PricingCard({
  tier,
  billingPeriod,
  currentTier,
  changeType = "same",
  hasActiveSubscription = false,
  isSignedIn = false,
  isPopular = false,
  onSelect,
  onPlanChange,
  isLoading = false,
  disabled = false,
}: PricingCardProps) {
  const { t } = useTranslation();
  const features = tier.features ?? [];
  const limits = Object.entries(tier.limits ?? {});
  // The current tier on another Billing cadence is still a Plan change
  // ("Switch billing"), offered only when the provider can do it.
  const isCadenceSwitch = currentTier === tier.id && changeType === "period_change";
  // A visitor without an account has no current plan, whatever the context's default tier.
  const isCurrentTier =
    currentTier === tier.id && !isCadenceSwitch && !(tier.catalogOnly && !isSignedIn);
  // "Coming soon" plans are shown but cannot be bought or switched to.
  const isSoon = tier.soon === true && !isCurrentTier;
  const price = tier.price[billingPeriod];
  const yearlyPrice = tier.price.yearly;
  const monthlyPrice = tier.price.monthly;

  const savings =
    billingPeriod === "yearly" && monthlyPrice > 0
      ? calculateYearlySavings(monthlyPrice, yearlyPrice, tier.currency)
      : null;

  const productId = billingPeriod === "yearly" ? tier.yearly?.id : tier.monthly?.id;
  // Free lives in the catalog only: no product, no checkout.
  const isFreePlan = tier.catalogOnly === true && monthlyPrice === 0 && yearlyPrice === 0;
  // A plan with no product for this cadence cannot be bought here.
  const canBuy = !(tier.catalogOnly || !productId);
  const freeHref = isSignedIn ? "/" : "/auth/sign-up";

  const handleSelect = () => {
    if (disabled || isLoading || isCurrentTier || isSoon || !canBuy) {
      return;
    }

    // A subscriber changes plan in the dialog; anyone else checks out the
    // product of the chosen Billing period. Without `onPlanChange` a subscriber's
    // click does nothing: it never falls back to `onSelect`.
    const action = resolvePricingAction({
      billingPeriod,
      changesPlan: hasActiveSubscription,
      tier,
    });
    if (action.kind === "plan-change") {
      onPlanChange?.(action.tier);
    } else if (action.kind === "checkout") {
      onSelect?.(action.productId);
    }
  };

  const getButtonText = () => {
    if (isCurrentTier) {
      return t("pricing.currentPlan", "Current Plan");
    }
    if (isSoon) {
      return t("pricing.soon", "Coming soon");
    }
    if (isFreePlan) {
      return isSignedIn ? t("pricing.goToApp") : t("pricing.startFree");
    }
    if (!canBuy) {
      return t("pricing.contactSales", "Contact Sales");
    }
    if (hasActiveSubscription) {
      if (isCadenceSwitch) {
        return t("pricing.switchBilling", "Switch billing");
      }
      if (changeType === "downgrade") {
        return t("pricing.downgrade", "Downgrade");
      }
      return t("pricing.upgrade", "Upgrade");
    }
    if (tier.id === "basic" || tier.price.monthly === 0) {
      return t("pricing.getStarted", "Get Started");
    }
    return t("pricing.subscribe", "Subscribe");
  };

  const getButtonIcon = () => {
    if (isCurrentTier || isSoon || !hasActiveSubscription) {
      return null;
    }
    if (changeType === "downgrade") {
      return <ArrowDown aria-hidden="true" />;
    }
    if (changeType === "upgrade") {
      return <ArrowUp aria-hidden="true" />;
    }
    return null;
  };

  const isMainChoice = isPopular || changeType === "upgrade";
  const buttonVariant =
    !isCurrentTier && changeType !== "downgrade" && isMainChoice ? "default" : "outline";

  return (
    // The emphasis rule is 4px thicker: in a row it grows upwards, so the plans stay level.
    <Card
      className={isPopular ? "md:-mt-1" : undefined}
      variant={isPopular ? "emphasis" : "default"}
    >
      <CardHeader className="gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="wrap-anywhere font-display font-black text-3xl leading-none">
              {tier.name}
            </h2>
            {isPopular && (
              <Badge className="border-transparent bg-sun text-navy">
                {t("pricing.card.popular")}
              </Badge>
            )}
            {isSoon && <Badge variant="secondary">{t("pricing.soon", "Coming soon")}</Badge>}
          </div>
          <p className="text-muted-foreground text-sm md:min-h-10">{tier.description}</p>
        </div>

        <div className="space-y-2">
          <p className="flex flex-wrap items-baseline gap-x-1">
            <span className="font-display font-black text-5xl tabular-nums leading-none md:text-4xl">
              {price === 0 ? t("pricing.card.free") : formatPrice(price, tier.currency)}
            </span>
            {price > 0 && (
              <span className="text-muted-foreground text-sm">
                {billingPeriod === "yearly"
                  ? t("pricing.card.perYear")
                  : t("pricing.card.perMonth")}
              </span>
            )}
          </p>
          {/* Two lines in a narrow column: kept free on every plan, so the lists below line up. */}
          {billingPeriod === "yearly" && (
            <div className="text-sm md:min-h-10">
              {savings && (
                <p className="flex items-start gap-1.5">
                  <Tag aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>
                    <span className="font-semibold">
                      {t("billing.savePercent", { percent: savings.percentage })}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      {t("pricing.card.yearlySaving", { amount: savings.formattedAmount })}
                    </span>
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-6 text-sm">
        {features.length > 0 && (
          <div className="space-y-3">
            <p className="font-semibold">{t("pricing.card.includes")}</p>
            <ul className="space-y-2 text-muted-foreground">
              {features.map((feature: string) => (
                <li className="flex items-start gap-2" key={`${tier.id}-feature-${feature}`}>
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-foreground" />
                  <span>{t(`pricing.features.${feature}`, { defaultValue: feature })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {limits.length > 0 && (
          <div className="space-y-1">
            <p className="font-semibold">{t("pricing.card.limits")}</p>
            <dl className="divide-y">
              {limits.map(([key, value]) => (
                <div className="flex items-center justify-between gap-3 py-2" key={key}>
                  <dt className="text-muted-foreground">
                    {t(`pricing.limits.${key}`, {
                      defaultValue: key.replace(/([A-Z])/g, " $1").toLowerCase(),
                    })}
                  </dt>
                  <dd className="shrink-0 font-semibold tabular-nums">
                    {value === UNLIMITED ? (
                      <>
                        <InfinityIcon aria-hidden="true" className="size-4" />
                        <span className="sr-only">{t("pricing.unlimited")}</span>
                      </>
                    ) : (
                      formatLimit(key, value)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </CardContent>

      <CardFooter>
        {isFreePlan && !isCurrentTier ? (
          <Button asChild className="w-full" size="lg" variant="outline">
            <Link to={freeHref}>{getButtonText()}</Link>
          </Button>
        ) : (
          <Button
            className="w-full"
            disabled={disabled || isLoading || isCurrentTier || isSoon || !canBuy}
            onClick={handleSelect}
            size="lg"
            variant={buttonVariant}
          >
            {isLoading ? (
              t("common.processing", "Processing...")
            ) : (
              <>
                {getButtonIcon()}
                {getButtonText()}
              </>
            )}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

const calculateYearlySavings = (monthlyPrice: number, yearlyPrice: number, currency?: string) => {
  const MONTHS_IN_YEAR = 12;
  const PERCENTAGE_MULTIPLIER = 100;

  if (monthlyPrice <= 0 || yearlyPrice <= 0) {
    return null;
  }

  const monthlyYearlyTotal = monthlyPrice * MONTHS_IN_YEAR;
  const savingsAmount = Math.max(0, monthlyYearlyTotal - yearlyPrice);

  if (savingsAmount === 0) {
    return null;
  }

  const savingsPercentage = (savingsAmount / monthlyYearlyTotal) * PERCENTAGE_MULTIPLIER;

  return {
    percentage: savingsPercentage.toFixed(1),
    formattedAmount: formatPrice(savingsAmount, currency),
  };
};
