import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMembership } from "@/contexts/membership-context";
import { pricingTiersQueryOptions } from "@/hooks/use-pricing-tiers";
import type { MembershipTier } from "@/types/membership";
import type { PricingTier } from "@/types/pricing";
import { BillingPeriodSwitch } from "./billing-period-switch";
import { MembershipBadge } from "./membership-badge";
import { MembershipPlanChangeDialog } from "./membership-plan-change-dialog";
import { PlanColumns } from "./plan-columns";
import { PricingCard } from "./pricing-card";

export type UpgradeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentTier: MembershipTier;
  /** Starts a checkout, for someone with no Subscription. */
  onUpgrade: (tierId: string, billingPeriod: "monthly" | "yearly") => void;
  isLoading?: boolean;
};

export function UpgradeDialog({
  open,
  onOpenChange,
  currentTier,
  onUpgrade,
  isLoading = false,
}: UpgradeDialogProps) {
  const { t } = useTranslation();
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">("monthly");
  const [selectedTier, setSelectedTier] = useState<string>();

  // A subscriber's choice moves to the Plan change dialog, which takes this one's place.
  const [planChangeTier, setPlanChangeTier] = useState<PricingTier | null>(null);
  const [showPlanChangeDialog, setShowPlanChangeDialog] = useState(false);

  const { changesPlan, getPlanChangeType } = useMembership();

  const { data: allTiersRaw = [] } = useQuery(pricingTiersQueryOptions());

  // Sort tiers by displayOrder and filter to plan changes (upgrades + downgrades)
  const allTiers = [...allTiersRaw].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

  const hasYearlyPlans = allTiers.some((tier) => tier.price.yearly > 0);
  const savingsPercent = Math.max(...allTiers.map((tier) => tier.yearlySavingsPercent ?? 0), 0);

  const availableTiers = allTiers.filter((tier) => {
    const changeType = getPlanChangeType(tier.id);
    return changeType === "upgrade" || changeType === "downgrade";
  });

  const handleUpgrade = (tierId: string) => {
    setSelectedTier(tierId);
    onUpgrade(tierId, billingPeriod);
  };

  const handlePlanChange = (tier: PricingTier) => {
    setPlanChangeTier(tier);
    setShowPlanChangeDialog(true);
    onOpenChange(false);
  };

  if (availableTiers.length === 0) {
    return (
      <Dialog onOpenChange={onOpenChange} open={open}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("billing.upgradeDialog.noChangesTitle")}</DialogTitle>
            <DialogDescription>{t("billing.upgradeDialog.noChangesDescription")}</DialogDescription>
          </DialogHeader>
          <MembershipBadge size="lg" tier={currentTier} />
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} variant="outline">
              {t("billing.upgradeDialog.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <>
      <Dialog onOpenChange={onOpenChange} open={open}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
          <DialogHeader className="gap-4 text-left">
            <div className="space-y-2 pr-6">
              <DialogTitle className="font-black font-display text-3xl leading-none">
                {t("billing.upgradeDialog.title")}
              </DialogTitle>
              <DialogDescription>{t("billing.upgradeDialog.subtitle")}</DialogDescription>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-sm">
                {t("billing.upgradeDialog.currentlyOn")}
              </span>
              <MembershipBadge tier={currentTier} />
            </div>
          </DialogHeader>

          <div className="space-y-6 pt-4">
            {hasYearlyPlans && (
              <BillingPeriodSwitch
                onValueChange={setBillingPeriod}
                savingsPercent={savingsPercent}
                value={billingPeriod}
              />
            )}

            <PlanColumns>
              {availableTiers.map((tier) => (
                <PricingCard
                  billingPeriod={billingPeriod}
                  changeType={getPlanChangeType(tier.id)}
                  currentTier={currentTier}
                  disabled={isLoading}
                  hasActiveSubscription={changesPlan}
                  isLoading={isLoading && selectedTier === tier.id}
                  isPopular={tier.id === "pro"}
                  key={tier.id}
                  onPlanChange={handlePlanChange}
                  onSelect={handleUpgrade}
                  tier={tier}
                />
              ))}
            </PlanColumns>
          </div>
        </DialogContent>
      </Dialog>
      <MembershipPlanChangeDialog
        billingPeriod={billingPeriod}
        onBillingPeriodChange={setBillingPeriod}
        onOpenChange={setShowPlanChangeDialog}
        open={showPlanChangeDialog}
        targetTier={planChangeTier}
      />
    </>
  );
}
