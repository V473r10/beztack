import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PlanChangeType } from "@/contexts/membership-context";
import {
  type AnyPlanChangePreview,
  type PlanChangePreview,
  usePlanChangePreview,
} from "@/hooks/use-plan-change-preview";
import { pricingTiersQueryOptions } from "@/hooks/use-pricing-tiers";
import { getBillingErrorMessage, isUpgradeUnavailableError } from "@/lib/billing-errors";
import { formatDate, formatPrice } from "@/lib/format";
import type { PricingTier } from "@/types/pricing";

const MAX_FEATURES_TO_SHOW = 4;

type ChangeTypeConfig = {
  icon: LucideIcon;
  title: string;
  description: string;
  confirmText: string;
};

function getChangeTypeConfig(
  changeType: PlanChangeType,
  t: (key: string, fallback: string) => string,
): ChangeTypeConfig {
  const configs: Record<PlanChangeType, ChangeTypeConfig> = {
    upgrade: {
      icon: ArrowUp,
      title: t("billing.planChange.upgradeTitle", "Upgrade Your Plan"),
      description: t(
        "billing.planChange.upgradeDescription",
        "Unlock more features and higher limits with this upgrade.",
      ),
      confirmText: t("billing.planChange.confirmUpgrade", "Confirm Upgrade"),
    },
    downgrade: {
      icon: ArrowDown,
      title: t("billing.planChange.downgradeTitle", "Change Your Plan"),
      description: t(
        "billing.planChange.downgradeDescription",
        "Review the changes before switching to a lower plan.",
      ),
      confirmText: t("billing.planChange.confirmDowngrade", "Continue"),
    },
    same: {
      icon: RefreshCw,
      title: t("billing.planChange.switchTitle", "Switch Billing Period"),
      description: t(
        "billing.planChange.switchDescription",
        "Change your billing period for this plan.",
      ),
      confirmText: t("billing.planChange.confirmSwitch", "Switch Plan"),
    },
    period_change: {
      icon: RefreshCw,
      title: t("billing.planChange.switchTitle", "Switch Billing Period"),
      description: t(
        "billing.planChange.switchDescription",
        "Change your billing period for this plan.",
      ),
      confirmText: t("billing.planChange.confirmSwitch", "Switch Plan"),
    },
  };

  return configs[changeType];
}

type PlanChangePreviewSummaryProps = {
  preview: AnyPlanChangePreview | undefined;
  isLoading: boolean;
  error: Error | null;
};

function cadenceSuffix(cadence: "monthly" | "yearly", t: TFunction): string {
  return t(`billing.cadenceUnit.${cadence}`);
}

const PLAN_NAME_CLASS = "wrap-anywhere font-display font-black text-3xl capitalize leading-none";

type PreviewPlanProps = {
  label: string;
  plan: PlanChangePreview["currentPlan"];
  className?: string;
};

function PreviewPlan({ label, plan, className }: PreviewPlanProps) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <p className="text-muted-foreground">{label}</p>
      <p className={`mt-1 ${PLAN_NAME_CLASS}`}>
        {t(`membership.tiers.${plan.canonicalTierId}`, { defaultValue: plan.canonicalTierId })}
      </p>
      <p className="mt-1.5 tabular-nums">
        {t("billing.planChange.pricePerCadence", {
          price: formatPrice(plan.price.amount, plan.price.currency),
          cadence: cadenceSuffix(plan.billingCadence, t),
        })}
      </p>
    </div>
  );
}

/**
 * What the Plan change costs, exactly as the server's Plan change preview
 * says. Nothing here is recomputed on the client.
 */
export function PlanChangePreviewSummary({
  preview,
  isLoading,
  error,
}: PlanChangePreviewSummaryProps) {
  const { t } = useTranslation();

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle aria-hidden="true" />
        <AlertDescription>
          {isUpgradeUnavailableError(error)
            ? getBillingErrorMessage(t, error, error.message)
            : `${t("billing.planChange.previewError", "We couldn't price this plan change.")} ${error.message}`}
        </AlertDescription>
      </Alert>
    );
  }

  if (isLoading || !preview) {
    return (
      <div
        className="flex items-center gap-2 border-rule border-t-4 pt-4 text-muted-foreground text-sm"
        role="status"
      >
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        {t("billing.planChange.previewLoading", "Calculating your plan change...")}
      </div>
    );
  }

  if (preview.kind === "admin-tier-override-preview") {
    const { targetPlan } = preview;
    return (
      <div className="space-y-2 border-rule border-t-4 pt-4 text-sm">
        <p className="text-muted-foreground">
          {t("billing.planChange.adminTierOverride", "Admin tier override")}
        </p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className={PLAN_NAME_CLASS}>
            {t(`membership.tiers.${targetPlan.canonicalTierId}`, {
              defaultValue: targetPlan.canonicalTierId,
            })}
          </span>
          <span className="text-muted-foreground">
            {"/ "}
            {cadenceSuffix(targetPlan.billingCadence, t)}
          </span>
        </p>
        <p>
          {t(
            "billing.planChange.adminTierOverrideNoPayment",
            "Takes effect immediately. No payment is charged and real subscriptions are unchanged.",
          )}
        </p>
      </div>
    );
  }

  const { currentPlan, targetPlan, firstPayment } = preview;

  return (
    <div className="text-sm">
      <div className="grid grid-cols-2 divide-x border-rule border-t-4 pt-4 pb-5">
        <PreviewPlan
          className="pr-4"
          label={t("billing.planChange.currentPlan", "Current Plan")}
          plan={currentPlan}
        />
        <PreviewPlan
          className="pl-4"
          label={t("billing.planChange.newPlan", "New Plan")}
          plan={targetPlan}
        />
      </div>

      {preview.direction === "upgrade" ? (
        <div className="space-y-3">
          <dl>
            <div className="flex items-baseline justify-between gap-4 border-t py-3">
              <dt className="text-muted-foreground">
                {t("billing.planChange.credit", {
                  defaultValue: "Credit for {{days}} unused days",
                  days: preview.currentPeriod?.daysRemaining ?? 0,
                })}
              </dt>
              <dd className="font-semibold tabular-nums">
                {`-${formatPrice(firstPayment.credit, firstPayment.currency)}`}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-t pt-3">
              <dt className="font-semibold">
                {t("billing.planChange.dueToday", "Due today (estimate)")}
              </dt>
              <dd className="font-display font-black text-4xl tabular-nums leading-none">
                {formatPrice(firstPayment.amount, firstPayment.currency)}
              </dd>
            </div>
          </dl>
          <p>
            {t("billing.planChange.thenFullAmount", {
              defaultValue: "Then {{price}} each period.",
              price: formatPrice(firstPayment.fullAmount, firstPayment.currency),
            })}
          </p>
          <p className="text-muted-foreground text-xs">
            {t(
              "billing.planChange.prorationEstimateNote",
              "This is an estimate: your payment provider prorates by the second, so the final charge may differ slightly.",
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-2 border-t pt-4">
          <p className="flex items-center gap-2 font-semibold">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            {t("billing.planChange.pendingTitle", "Pending plan change")}
          </p>
          <p>
            {t(
              "billing.planChange.pendingNotice",
              "It activates at your next renewal. Nothing is charged today.",
            )}
          </p>
          <p className="text-muted-foreground">
            {preview.effectiveAt
              ? t("billing.planChange.startsOn", {
                  defaultValue: "You keep your current plan until {{date}}, then pay {{price}}.",
                  date: formatDate(preview.effectiveAt, { dateStyle: "long" }),
                  price: formatPrice(firstPayment.fullAmount, firstPayment.currency),
                })
              : t("billing.planChange.startsAtRenewal", {
                  defaultValue:
                    "You keep your current plan until the next renewal, then pay {{price}}.",
                  price: formatPrice(firstPayment.fullAmount, firstPayment.currency),
                })}
          </p>
        </div>
      )}
    </div>
  );
}

export type PlanChangeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Current Subscription the preview is priced against. */
  subscriptionId?: string;
  targetTier: PricingTier | null;
  changeType: PlanChangeType;
  billingPeriod: "monthly" | "yearly";
  onBillingPeriodChange: (period: "monthly" | "yearly") => void;
  /** Called with the preview the person saw, so nothing unpriced can be accepted. */
  onConfirm: (productId: string, confirmedPreview: AnyPlanChangePreview) => Promise<void>;
  isLoading?: boolean;
};

export function PlanChangeDialog({
  open,
  onOpenChange,
  subscriptionId,
  targetTier,
  changeType,
  billingPeriod,
  onBillingPeriodChange,
  onConfirm,
  isLoading = false,
}: PlanChangeDialogProps) {
  const { t } = useTranslation();
  const [confirmDowngrade, setConfirmDowngrade] = useState(false);
  const [showDowngradeWarning, setShowDowngradeWarning] = useState(false);

  const { data: allTiers = [] } = useQuery(pricingTiersQueryOptions());

  const previewQuery = usePlanChangePreview({
    subscriptionId,
    targetTierId: targetTier?.id,
    billingPeriod,
    enabled: open,
  });

  const hasYearlyPlans = allTiers.some((tier) => tier.price.yearly > 0);
  const savingsPercent = Math.max(...allTiers.map((tier) => tier.yearlySavingsPercent ?? 0), 0);

  if (!targetTier) {
    return null;
  }

  const productId = billingPeriod === "yearly" ? targetTier.yearly?.id : targetTier.monthly?.id;
  // Accepting is only offered for a change the server has priced.
  const confirmedPreview = previewQuery.data;
  const canConfirm = Boolean(productId && confirmedPreview) && !isLoading;

  // Every way out (Cancel, Escape, the overlay) starts the next change from its preview,
  // with the Downgrade checkbox clear.
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setConfirmDowngrade(false);
      setShowDowngradeWarning(false);
    }
    onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    if (!(productId && confirmedPreview && canConfirm)) {
      return;
    }

    // For downgrades, show warning first
    if (changeType === "downgrade" && !showDowngradeWarning) {
      setShowDowngradeWarning(true);
      return;
    }

    try {
      await onConfirm(productId, confirmedPreview);
    } catch {
      // The Membership context reports the error. The dialog stays open on the
      // preview, which may have changed, with the Downgrade checkbox clear.
      setConfirmDowngrade(false);
      setShowDowngradeWarning(false);
      return;
    }
    handleOpenChange(false);
  };

  const handleCancel = () => handleOpenChange(false);

  // Downgrade warning dialog
  if (showDowngradeWarning && changeType === "downgrade") {
    return (
      <AlertDialog onOpenChange={handleOpenChange} open={open}>
        <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <AlertDialogHeader className="text-left">
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
              {t("billing.downgradeWarning.title", "Confirm Downgrade")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "billing.downgradeWarning.description",
                "You're about to downgrade your plan. Some features may become unavailable.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-5 border-emphasis border-t-4 pt-4 pb-2 text-sm">
            <div className="space-y-2">
              <h3 className="font-semibold">
                {t("billing.downgradeWarning.lossTitle", "You may lose access to:")}
              </h3>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  {t(
                    "billing.downgradeWarning.loss1",
                    "Premium features exclusive to your current plan",
                  )}
                </li>
                <li>{t("billing.downgradeWarning.loss2", "Higher usage limits")}</li>
                <li>{t("billing.downgradeWarning.loss3", "Priority support")}</li>
              </ul>
            </div>

            <div className="flex items-start gap-3">
              <Checkbox
                checked={confirmDowngrade}
                id="confirm-downgrade"
                onCheckedChange={(checked) => setConfirmDowngrade(checked === true)}
              />
              <Label
                className="cursor-pointer text-muted-foreground text-sm leading-relaxed"
                htmlFor="confirm-downgrade"
              >
                {t(
                  "billing.downgradeWarning.confirmText",
                  "I understand that I may lose access to certain features and my usage limits will be reduced.",
                )}
              </Label>
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancel}>
              {t("common.cancel", "Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction disabled={!(confirmDowngrade && canConfirm)} onClick={handleConfirm}>
              {isLoading ? (
                <>
                  <Loader2 aria-hidden="true" className="animate-spin" />
                  {t("common.processing", "Processing...")}
                </>
              ) : (
                t("billing.downgradeWarning.confirm", "Confirm Downgrade")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  const config = getChangeTypeConfig(changeType, t);
  const ChangeIcon = config.icon;

  // Main plan change dialog
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 pr-6">
            <ChangeIcon aria-hidden="true" className="size-5 shrink-0" />
            {config.title}
          </DialogTitle>
          <DialogDescription>{config.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          <PlanChangePreviewSummary
            error={previewQuery.error}
            isLoading={previewQuery.isLoading}
            preview={previewQuery.data}
          />

          {/* Billing Period Selection */}
          {hasYearlyPlans && (
            <div className="space-y-2">
              <Label htmlFor="plan-change-period">
                {t("billing.planChange.billingPeriod", "Billing Period")}
              </Label>
              <Select
                onValueChange={(value) => onBillingPeriodChange(value as "monthly" | "yearly")}
                value={billingPeriod}
              >
                <SelectTrigger id="plan-change-period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{t("billing.monthly", "Monthly")}</SelectItem>
                  <SelectItem value="yearly">
                    {t("billing.yearly", "Yearly")}
                    {savingsPercent > 0 && (
                      <Badge className="ml-2" variant="secondary">
                        {t("billing.savePercent", {
                          defaultValue: "Save {{percent}}%",
                          percent: savingsPercent,
                        })}
                      </Badge>
                    )}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Features comparison for upgrade */}
          {changeType === "upgrade" && targetTier.features && (
            <div className="space-y-2">
              <p className="font-semibold text-sm">
                {t("billing.planChange.newFeatures", "New Features You'll Get")}
              </p>
              <ul className="space-y-2">
                {targetTier.features.slice(0, MAX_FEATURES_TO_SHOW).map((feature) => (
                  <li className="flex items-center gap-2 text-sm" key={feature}>
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                    {t(`pricing.features.${feature}`, feature)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button disabled={isLoading} onClick={handleCancel} variant="outline">
            {t("common.cancel", "Cancel")}
          </Button>
          <Button disabled={!canConfirm} onClick={handleConfirm}>
            {isLoading ? (
              <>
                <Loader2 aria-hidden="true" className="animate-spin" />
                {t("common.processing", "Processing...")}
              </>
            ) : (
              config.confirmText
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
