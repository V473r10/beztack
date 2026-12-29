import { useQuery } from "@tanstack/react-query";
import { CircleSlash, ClipboardCheck, CreditCard, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { MembershipPlanChangeDialog } from "@/components/payments/membership-plan-change-dialog";
import { Button } from "@/components/ui/button";
import { useMembership } from "@/contexts/membership-context";
import { pricingTiersQueryOptions } from "@/hooks/use-pricing-tiers";
import { type CheckoutSelection, readCheckoutSelection } from "@/lib/checkout-resume";
import type { PricingTier } from "@/types/pricing";
import { CheckoutResult, PlanSummary, PlanSummarySkeleton } from "./checkout-result";

type CheckoutConfirmViewProps = {
  selection: CheckoutSelection | null;
  tier: PricingTier | undefined;
  isLoadingTiers: boolean;
  isStarting: boolean;
  onContinue: (productId: string) => void;
};

/** The plan picked before sign-up, and the action that resumes its checkout. */
export function CheckoutConfirmView({
  selection,
  tier,
  isLoadingTiers,
  isStarting,
  onContinue,
}: CheckoutConfirmViewProps) {
  const { t } = useTranslation();

  if (isLoadingTiers) {
    return (
      <CheckoutResult icon={ClipboardCheck} title={t("billing.checkoutConfirm.title")}>
        <PlanSummarySkeleton />
      </CheckoutResult>
    );
  }

  const productId =
    selection && tier
      ? (selection.billingPeriod === "yearly" ? tier.yearly : tier.monthly)?.id
      : null;

  if (!(selection && tier && productId) || tier.soon) {
    return (
      <CheckoutResult
        actions={
          <Button asChild size="lg">
            <Link to="/pricing">{t("billing.checkoutConfirm.choosePlan")}</Link>
          </Button>
        }
        description={t("billing.checkoutConfirm.unavailableDescription")}
        icon={CircleSlash}
        title={t("billing.checkoutConfirm.unavailableTitle")}
      />
    );
  }

  return (
    <CheckoutResult
      actions={
        <>
          <Button disabled={isStarting} onClick={() => onContinue(productId)} size="lg">
            {isStarting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <CreditCard aria-hidden="true" />
            )}
            {t("billing.checkoutConfirm.continue")}
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/pricing">{t("billing.checkoutConfirm.choosePlan")}</Link>
          </Button>
        </>
      }
      description={t("billing.checkoutConfirm.description")}
      icon={ClipboardCheck}
      title={t("billing.checkoutConfirm.title")}
    >
      <PlanSummary
        label={t("billing.checkoutConfirm.plan")}
        name={tier.name}
        price={{
          amount: tier.price[selection.billingPeriod],
          currency: tier.currency,
          cadence: `/ ${t(`billing.cadenceUnit.${selection.billingPeriod}`)}`,
        }}
      />
    </CheckoutResult>
  );
}

/**
 * `/checkout-confirm?tier=&billingPeriod=`: resumes the plan picked before sign-up.
 * A subscriber who lands here changes plan instead, in the dialog with its preview.
 */
export default function CheckoutConfirm() {
  const location = useLocation();
  const selection = readCheckoutSelection(location.search);
  const { changesPlan, upgradeToTier, isLoading } = useMembership();
  const [showPlanChangeDialog, setShowPlanChangeDialog] = useState(false);
  const [changedBillingPeriod, setChangedBillingPeriod] = useState<"monthly" | "yearly">();

  const { data: tiers = [], isLoading: isLoadingTiers } = useQuery(pricingTiersQueryOptions());

  const tier = selection ? tiers.find((candidate) => candidate.id === selection.tierId) : undefined;

  return (
    <>
      <CheckoutConfirmView
        isLoadingTiers={isLoadingTiers}
        isStarting={isLoading}
        onContinue={(productId) => {
          if (changesPlan) {
            setShowPlanChangeDialog(true);
          } else if (selection) {
            upgradeToTier(productId, selection.billingPeriod).catch(() => {
              // The membership context reports checkout errors.
            });
          }
        }}
        selection={selection}
        tier={tier}
      />
      {selection && (
        <MembershipPlanChangeDialog
          billingPeriod={changedBillingPeriod ?? selection.billingPeriod}
          onBillingPeriodChange={setChangedBillingPeriod}
          onOpenChange={setShowPlanChangeDialog}
          open={showPlanChangeDialog}
          targetTier={tier ?? null}
        />
      )}
    </>
  );
}
