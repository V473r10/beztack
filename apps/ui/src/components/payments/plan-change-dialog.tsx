import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ArrowDown, ArrowUp, Check, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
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
import { Separator } from "@/components/ui/separator";
import type { PlanChangeType } from "@/contexts/membership-context";
import { type AnyPlanChangePreview, usePlanChangePreview } from "@/hooks/use-plan-change-preview";
import { pricingTiersQueryOptions } from "@/hooks/use-pricing-tiers";
import { getBillingErrorMessage, isUpgradeUnavailableError } from "@/lib/billing-errors";
import { formatDate, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PricingTier } from "@/types/pricing";

const MAX_FEATURES_TO_SHOW = 4;

type ChangeTypeConfig = {
  icon: LucideIcon;
  iconColor: string;
  title: string;
  description: string;
  cardClass: string;
  buttonClass: string;
  confirmText: string;
};

function getChangeTypeConfig(
  changeType: PlanChangeType,
  t: (key: string, fallback: string) => string,
): ChangeTypeConfig {
  const configs: Record<PlanChangeType, ChangeTypeConfig> = {
    upgrade: {
      icon: ArrowUp,
      iconColor: "text-green-500",
      title: t("billing.planChange.upgradeTitle", "Upgrade Your Plan"),
      description: t(
        "billing.planChange.upgradeDescription",
        "Unlock more features and higher limits with this upgrade.",
      ),
      cardClass: "border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-900/20",
      buttonClass: "bg-green-700 text-white hover:bg-green-800",
      confirmText: t("billing.planChange.confirmUpgrade", "Confirm Upgrade"),
    },
    downgrade: {
      icon: ArrowDown,
      iconColor: "text-amber-500",
      title: t("billing.planChange.downgradeTitle", "Change Your Plan"),
      description: t(
        "billing.planChange.downgradeDescription",
        "Review the changes before switching to a lower plan.",
      ),
      cardClass: "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20",
      buttonClass: "bg-amber-700 text-white hover:bg-amber-800",
      confirmText: t("billing.planChange.confirmDowngrade", "Continue"),
    },
    same: {
      icon: RefreshCw,
      iconColor: "text-blue-500",
      title: t("billing.planChange.switchTitle", "Switch Billing Period"),
      description: t(
        "billing.planChange.switchDescription",
        "Change your billing period for this plan.",
      ),
      cardClass: "border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-900/20",
      buttonClass: "",
      confirmText: t("billing.planChange.confirmSwitch", "Switch Plan"),
    },
    period_change: {
      icon: RefreshCw,
      iconColor: "text-blue-500",
      title: t("billing.planChange.switchTitle", "Switch Billing Period"),
      description: t(
        "billing.planChange.switchDescription",
        "Change your billing period for this plan.",
      ),
      cardClass: "border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-900/20",
      buttonClass: "",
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
      <div
        className="rounded-lg border border-destructive/50 p-4 text-destructive text-sm"
        role="alert"
      >
        {isUpgradeUnavailableError(error)
          ? getBillingErrorMessage(t, error, error.message)
          : `${t("billing.planChange.previewError", "We couldn't price this plan change.")} ${error.message}`}
      </div>
    );
  }

  if (isLoading || !preview) {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-muted/20 p-4 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("billing.planChange.previewLoading", "Calculating your plan change...")}
      </div>
    );
  }

  if (preview.kind === "admin-tier-override-preview") {
    const { targetPlan } = preview;
    return (
      <div className="space-y-2 rounded-lg border p-4 text-sm">
        <div className="text-muted-foreground text-xs uppercase tracking-wide">
          {t("billing.planChange.adminTierOverride", "Admin tier override")}
        </div>
        <div className="font-semibold capitalize">
          {t(`membership.tiers.${targetPlan.canonicalTierId}`, {
            defaultValue: targetPlan.canonicalTierId,
          })}{" "}
          {"·"} {cadenceSuffix(targetPlan.billingCadence, t)}
        </div>
        <p className="text-muted-foreground">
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
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border bg-muted/30 p-4">
          <div className="mb-2 text-muted-foreground text-xs uppercase tracking-wide">
            {t("billing.planChange.currentPlan", "Current Plan")}
          </div>
          <div className="font-semibold capitalize">
            {t(`membership.tiers.${currentPlan.canonicalTierId}`, {
              defaultValue: currentPlan.canonicalTierId,
            })}
          </div>
          <div className="mt-1 text-muted-foreground text-sm">
            {t("billing.planChange.pricePerCadence", {
              price: formatPrice(currentPlan.price.amount, currentPlan.price.currency),
              cadence: cadenceSuffix(currentPlan.billingCadence, t),
            })}
          </div>
        </div>
        <div className="rounded-lg border p-4">
          <div className="mb-2 text-muted-foreground text-xs uppercase tracking-wide">
            {t("billing.planChange.newPlan", "New Plan")}
          </div>
          <div className="font-semibold capitalize">
            {t(`membership.tiers.${targetPlan.canonicalTierId}`, {
              defaultValue: targetPlan.canonicalTierId,
            })}
          </div>
          <div className="mt-1 text-sm">
            {t("billing.planChange.pricePerCadence", {
              price: formatPrice(targetPlan.price.amount, targetPlan.price.currency),
              cadence: cadenceSuffix(targetPlan.billingCadence, t),
            })}
          </div>
        </div>
      </div>

      <div className="space-y-2 rounded-lg border bg-muted/20 p-4 text-sm">
        {preview.direction === "upgrade" ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t("billing.planChange.credit", {
                  defaultValue: "Credit for {{days}} unused days",
                  days: preview.currentPeriod?.daysRemaining ?? 0,
                })}
              </span>
              <span className="font-medium text-green-600 dark:text-green-400">
                {`-${formatPrice(firstPayment.credit, firstPayment.currency)}`}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t("billing.planChange.dueToday", "Due today (estimate)")}
              </span>
              <span className="font-semibold">
                {formatPrice(firstPayment.amount, firstPayment.currency)}
              </span>
            </div>
            <p className="text-muted-foreground text-xs">
              {t(
                "billing.planChange.prorationEstimateNote",
                "This is an estimate: your payment provider prorates by the second, so the final charge may differ slightly.",
              )}
            </p>
            <p className="text-muted-foreground text-xs">
              {t("billing.planChange.thenFullAmount", {
                defaultValue: "Then {{price}} each period.",
                price: formatPrice(firstPayment.fullAmount, firstPayment.currency),
              })}
            </p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Badge variant="secondary">
                {t("billing.planChange.pendingTitle", "Pending plan change")}
              </Badge>
              <span className="text-muted-foreground text-xs">
                {t(
                  "billing.planChange.pendingNotice",
                  "It activates at your next renewal. Nothing is charged today.",
                )}
              </span>
            </div>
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
          </>
        )}
      </div>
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
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30">
              <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400" />
            </div>
            <AlertDialogTitle className="text-center">
              {t("billing.downgradeWarning.title", "Confirm Downgrade")}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-center">
              {t(
                "billing.downgradeWarning.description",
                "You're about to downgrade your plan. Some features may become unavailable.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-4 py-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20">
              <h4 className="mb-2 font-medium text-amber-800 text-sm dark:text-amber-200">
                {t("billing.downgradeWarning.lossTitle", "You may lose access to:")}
              </h4>
              <ul className="space-y-1 text-amber-700 text-sm dark:text-amber-300">
                <li>
                  {"•"}{" "}
                  {t(
                    "billing.downgradeWarning.loss1",
                    "Premium features exclusive to your current plan",
                  )}
                </li>
                <li>
                  {"•"} {t("billing.downgradeWarning.loss2", "Higher usage limits")}
                </li>
                <li>
                  {"•"} {t("billing.downgradeWarning.loss3", "Priority support")}
                </li>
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
            <AlertDialogAction
              className="bg-amber-700 text-white hover:bg-amber-800"
              disabled={!(confirmDowngrade && canConfirm)}
              onClick={handleConfirm}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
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

  // Main plan change dialog
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          {(() => {
            const config = getChangeTypeConfig(changeType, t);
            const IconComponent = config.icon;
            return (
              <>
                <DialogTitle className="flex items-center gap-2">
                  <IconComponent className={cn("h-5 w-5", config.iconColor)} />
                  {config.title}
                </DialogTitle>
                <DialogDescription>{config.description}</DialogDescription>
              </>
            );
          })()}
        </DialogHeader>

        <div className="space-y-6 py-4">
          <PlanChangePreviewSummary
            error={previewQuery.error}
            isLoading={previewQuery.isLoading}
            preview={previewQuery.data}
          />

          <Separator />

          {/* Billing Period Selection */}
          {hasYearlyPlans && (
            <div className="space-y-2">
              <Label>{t("billing.planChange.billingPeriod", "Billing Period")}</Label>
              <Select
                onValueChange={(value) => onBillingPeriodChange(value as "monthly" | "yearly")}
                value={billingPeriod}
              >
                <SelectTrigger>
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
              <Label className="text-muted-foreground text-sm">
                {t("billing.planChange.newFeatures", "New Features You'll Get")}
              </Label>
              <ul className="space-y-2">
                {targetTier.features.slice(0, MAX_FEATURES_TO_SHOW).map((feature) => (
                  <li className="flex items-center gap-2 text-sm" key={feature}>
                    <Check className="h-4 w-4 text-green-500" />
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
          {(() => {
            const config = getChangeTypeConfig(changeType, t);
            return (
              <Button
                className={cn(config.buttonClass)}
                disabled={!canConfirm}
                onClick={handleConfirm}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("common.processing", "Processing...")}
                  </>
                ) : (
                  config.confirmText
                )}
              </Button>
            );
          })()}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
