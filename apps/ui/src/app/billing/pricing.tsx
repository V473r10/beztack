import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Check, Minus } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { BillingPeriodSwitch } from "@/components/payments/billing-period-switch";
import { MembershipPlanChangeDialog } from "@/components/payments/membership-plan-change-dialog";
import { PlanColumns } from "@/components/payments/plan-columns";
import { PricingCard } from "@/components/payments/pricing-card";
import { resolvePricingAction, resolveTierProductId } from "@/components/payments/pricing-actions";
import { PricingBar } from "@/components/pricing-bar";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PlanChangeType } from "@/contexts/membership-context";
import { useMembership } from "@/contexts/membership-context";
import { pricingTiersQueryOptions } from "@/hooks/use-pricing-tiers";
import { authClient } from "@/lib/auth-client";
import { isProviderRateLimitedError } from "@/lib/billing-errors";
import { getSignUpPathForCheckout } from "@/lib/checkout-resume";
import type { PricingTier } from "@/types/pricing";
import {
  type Comparison,
  type ComparisonRow,
  type ComparisonValue,
  buildComparison,
} from "./pricing-comparison";

const LOADING_SKELETONS = [1, 2, 3, 4];

function ComparisonCell({ value }: { value: ComparisonValue }) {
  const { t } = useTranslation();

  if (value === true) {
    return (
      <>
        <Check aria-hidden="true" className="mx-auto size-4" />
        <span className="sr-only">{t("pricing.compare.included")}</span>
      </>
    );
  }
  if (value === false || value.kind === "missing") {
    return (
      <>
        <Minus aria-hidden="true" className="mx-auto size-4 text-muted-foreground" />
        <span className="sr-only">{t("pricing.compare.notIncluded")}</span>
      </>
    );
  }
  return (
    <span className="font-semibold tabular-nums">
      {value.kind === "unlimited" ? t("pricing.unlimited") : value.text}
    </span>
  );
}

/**
 * Fixed column widths, so the plans line up from one table to the next. The smallest
 * phones scroll it sideways, also from the keyboard.
 */
function FeatureComparisonTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: Comparison["columns"];
  rows: ComparisonRow[];
}) {
  const { t } = useTranslation();

  return (
    <div aria-label={label} className="overflow-x-auto" role="region" tabIndex={0}>
      <div className="min-w-80">
        <Table className="table-fixed text-xs sm:text-sm">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-3/10 pl-0 sm:w-2/5">{t("pricing.compare.feature")}</TableHead>
              {columns.map((column) => (
                <TableHead className="px-0.5 text-center font-semibold" key={column.id}>
                  {column.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow className="hover:bg-transparent" key={row.id}>
                <TableHead className="h-auto whitespace-normal py-3 pl-0" scope="row">
                  {row.name}
                </TableHead>
                {columns.map((column) => (
                  <TableCell className="px-0.5 py-3 text-center" key={column.id}>
                    <ComparisonCell value={row.values[column.id] ?? false} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function PlanSkeleton() {
  return (
    <Card>
      <CardHeader className="gap-4">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-12 w-32" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </CardContent>
      <CardFooter>
        <Skeleton className="h-10 w-full" />
      </CardFooter>
    </Card>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="space-y-2">
      <h2 className="font-black font-display text-3xl leading-none lg:text-4xl">{title}</h2>
      <p className="text-muted-foreground">{description}</p>
    </div>
  );
}

export default function Pricing() {
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">("monthly");
  const [showPlanChangeDialog, setShowPlanChangeDialog] = useState(false);
  const [selectedTier, setSelectedTier] = useState<PricingTier | null>(null);
  const { currentTier, changesPlan, upgradeToTier, getPlanChangeType, isLoading, isTierUnknown } =
    useMembership();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();

  const {
    data: allTiers = [],
    error: tiersError,
    isLoading: isLoadingTiers,
    refetch: refetchTiers,
  } = useQuery(pricingTiersQueryOptions());

  const hasYearlyPlans = allTiers.some((tier) => tier.price.yearly > 0);
  const savingsPercent = Math.max(...allTiers.map((tier) => tier.yearlySavingsPercent ?? 0));

  const comparison = useMemo(
    () => buildComparison(allTiers, (key, fallback) => t(key, { defaultValue: fallback })),
    [allTiers, t],
  );

  const handleTierSelect = async (productId: string) => {
    // A visitor without an account signs up first, then resumes this checkout.
    if (!session) {
      const tier = allTiers.find(
        (candidate) => candidate.monthly?.id === productId || candidate.yearly?.id === productId,
      );
      if (tier) {
        navigate(getSignUpPathForCheckout({ tierId: tier.id, billingPeriod }));
        return;
      }
    }

    try {
      await upgradeToTier(productId, billingPeriod);
    } catch {
      // Error handling is managed by the membership context
    }
  };

  const handlePlanChange = useCallback((tier: PricingTier) => {
    setSelectedTier(tier);
    setShowPlanChangeDialog(true);
  }, []);

  // The closing call to action offers Pro for the chosen period: a subscriber
  // changes plan, anyone else checks out the Pro product (not the tier id).
  const proTier = allTiers.find((tier) => tier.id === "pro" && !tier.catalogOnly);
  const proProductId = proTier ? resolveTierProductId(proTier, billingPeriod) : undefined;
  const handleGetPro = () => {
    if (!proTier) {
      return;
    }
    const action = resolvePricingAction({ billingPeriod, changesPlan, tier: proTier });
    if (action.kind === "plan-change") {
      handlePlanChange(action.tier);
    } else if (action.kind === "checkout") {
      handleTierSelect(action.productId);
    }
  };

  const getChangeTypeForTier = useCallback(
    (tierId: string): PlanChangeType => {
      return getPlanChangeType(tierId, billingPeriod);
    },
    [getPlanChangeType, billingPeriod],
  );

  const faqItems = [
    {
      id: "faq-1",
      question: t("pricing.faq.changePlanQuestion"),
      answer: t("pricing.faq.changePlanAnswer"),
    },
    {
      id: "faq-2",
      question: t("pricing.faq.downgradeDataQuestion"),
      answer: t("pricing.faq.downgradeDataAnswer"),
    },
    {
      id: "faq-3",
      question: t("pricing.faq.setupFeeQuestion"),
      answer: t("pricing.faq.setupFeeAnswer"),
    },
    {
      id: "faq-4",
      question: t("pricing.faq.teamsQuestion"),
      answer: t("pricing.faq.teamsAnswer"),
    },
    {
      id: "faq-5",
      question: t("pricing.faq.trialQuestion"),
      answer: t("pricing.faq.trialAnswer"),
    },
  ];

  const renderPlans = () => {
    if (isLoadingTiers) {
      return (
        <PlanColumns>
          {LOADING_SKELETONS.map((id) => (
            <PlanSkeleton key={id} />
          ))}
        </PlanColumns>
      );
    }
    // A failed refresh keeps the plans already on screen.
    if (tiersError && allTiers.length === 0) {
      return (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>
            <p>
              {isProviderRateLimitedError(tiersError)
                ? t("billing.page.rateLimited")
                : t("pricing.loadError")}
            </p>
            <Button onClick={() => refetchTiers()} size="sm" type="button" variant="outline">
              {t("billing.page.retry")}
            </Button>
          </AlertDescription>
        </Alert>
      );
    }
    return (
      <PlanColumns>
        {allTiers.map((tier) => (
          <PricingCard
            billingPeriod={billingPeriod}
            changeType={getChangeTypeForTier(tier.id)}
            currentTier={isTierUnknown ? undefined : currentTier}
            hasActiveSubscription={changesPlan}
            isLoading={isLoading}
            isPopular={tier.id === "pro"}
            isSignedIn={Boolean(session)}
            key={tier.id}
            onPlanChange={handlePlanChange}
            onSelect={handleTierSelect}
            tier={tier}
          />
        ))}
      </PlanColumns>
    );
  };

  return (
    <div className="min-h-screen">
      <PricingBar isSignedIn={Boolean(session)} />

      {/* The bottom padding is for the demo banner, which would cover the last button on a phone. */}
      <main className="mx-auto max-w-6xl space-y-16 px-4 pt-10 pb-24 lg:space-y-24 lg:pt-16">
        <div className="space-y-8">
          <div className="space-y-3">
            <p className="font-semibold text-sm">{t("pricing.hero.badge")}</p>
            <h1 className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl">
              {t("pricing.hero.title")} {t("pricing.hero.titleHighlight")}
            </h1>
            <p className="max-w-2xl text-lg text-muted-foreground">{t("pricing.hero.subtitle")}</p>
          </div>

          {hasYearlyPlans && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <BillingPeriodSwitch
                onValueChange={setBillingPeriod}
                savingsPercent={savingsPercent}
                value={billingPeriod}
              />
              {billingPeriod === "yearly" && (
                <p className="flex items-center gap-1.5 text-sm">
                  <Check aria-hidden="true" className="size-4 shrink-0" />
                  {t("pricing.hero.annualBonus")}
                </p>
              )}
            </div>
          )}

          {renderPlans()}
        </div>

        {comparison.groups.length > 0 && (
          <section className="space-y-8">
            <SectionHeading
              description={t("pricing.compare.description")}
              title={t("pricing.compare.title")}
            />
            {comparison.groups.map((group) => (
              <Card className="gap-3" key={group.id}>
                <h3 className="font-semibold text-lg">{t(`pricing.compare.${group.id}`)}</h3>
                <FeatureComparisonTable
                  columns={comparison.columns}
                  label={t(`pricing.compare.${group.id}`)}
                  rows={group.rows}
                />
              </Card>
            ))}
          </section>
        )}

        <section className="grid gap-6 lg:grid-cols-3 lg:gap-10">
          <SectionHeading
            description={t("pricing.faq.description")}
            title={t("pricing.faq.title")}
          />
          <Card className="py-0 lg:col-span-2">
            <Accordion collapsible type="single">
              {faqItems.map((item) => (
                <AccordionItem key={item.id} value={item.id}>
                  <AccordionTrigger className="py-5 text-base">{item.question}</AccordionTrigger>
                  <AccordionContent className="pb-5 text-muted-foreground">
                    {item.answer}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </Card>
        </section>

        <Card variant="tile">
          <CardContent className="flex flex-col items-start gap-6 py-4 md:flex-row md:items-center md:justify-between">
            <SectionHeading
              description={t("pricing.cta.description")}
              title={t("pricing.cta.title")}
            />
            <Button disabled={isLoading || !proProductId} onClick={handleGetPro} size="lg">
              {t("pricing.cta.getStartedPro")}
            </Button>
          </CardContent>
        </Card>
      </main>

      <MembershipPlanChangeDialog
        billingPeriod={billingPeriod}
        onBillingPeriodChange={setBillingPeriod}
        onOpenChange={setShowPlanChangeDialog}
        open={showPlanChangeDialog}
        targetTier={selectedTier}
      />
    </div>
  );
}
