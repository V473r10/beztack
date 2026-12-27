import { useMembership } from "@/contexts/membership-context";
import type { PricingTier } from "@/types/pricing";
import { PlanChangeDialog } from "./plan-change-dialog";

export type MembershipPlanChangeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetTier: PricingTier | null;
  billingPeriod: "monthly" | "yearly";
  onBillingPeriodChange: (period: "monthly" | "yearly") => void;
};

/**
 * The one way to change plan: every page that offers plans opens this dialog,
 * which shows the server's preview and accepts only what the person confirms.
 */
export function MembershipPlanChangeDialog({
  open,
  onOpenChange,
  targetTier,
  billingPeriod,
  onBillingPeriodChange,
}: MembershipPlanChangeDialogProps) {
  const { activeSubscription, changePlan, getPlanChangeType, isLoading } = useMembership();

  return (
    <PlanChangeDialog
      billingPeriod={billingPeriod}
      changeType={targetTier ? getPlanChangeType(targetTier.id, billingPeriod) : "same"}
      isLoading={isLoading}
      onBillingPeriodChange={onBillingPeriodChange}
      onConfirm={async (productId, confirmedPreview) => {
        await changePlan(productId, { billingPeriod, confirmedPreview });
      }}
      onOpenChange={onOpenChange}
      open={open}
      subscriptionId={activeSubscription?.id}
      targetTier={targetTier}
    />
  );
}
