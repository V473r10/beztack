import { AlertCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BillingDashboard } from "@/components/payments/billing-dashboard";
import { PendingPlanChangeNotice } from "@/components/payments/pending-plan-change-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMembership } from "@/contexts/membership-context";
import { useActiveOrganization } from "@/hooks/use-organizations";
import { type StorageUsageOwner, useStorageUsage } from "@/hooks/use-storage-usage";
import { env } from "@/env";
import { isProviderRateLimitedError } from "@/lib/billing-errors";

const SKELETON_ITEMS = 3;
const SKELETON_ITEMS_COUNT = Array.from({ length: SKELETON_ITEMS }, (_, i) => i + 1);

/**
 * The File owner whose storage this page shows: the Membership target. In
 * organization mode that is the Active organization (the route already
 * requires a Billing manager); in user mode, the user's personal Files.
 */
function useStorageUsageOwner(): StorageUsageOwner | null {
  const { data: activeOrganization } = useActiveOrganization();
  if (env.VITE_SUBSCRIPTION_MODE !== "organization") {
    return { type: "user" };
  }
  return activeOrganization?.id
    ? { type: "organization", organizationId: activeOrganization.id }
    : null;
}

/** Known before any data arrives, so it shows in the loading and error states too. */
function BillingHeader() {
  const { t } = useTranslation();
  return (
    <div className="mb-8">
      <h1 className="mb-2 font-bold text-3xl">{t("billing.page.title")}</h1>
      <p className="text-muted-foreground">{t("billing.page.description")}</p>
    </div>
  );
}

export default function Billing() {
  const { t } = useTranslation();
  const {
    subscriptions,
    orders,
    meters,
    currentTier,
    tierConfig,
    isLoading,
    isChangingPlan,
    error,
    upgradeToTier,
    openBillingPortal,
    refreshMembership,
  } = useMembership();
  const { data: storageUsage } = useStorageUsage(useStorageUsageOwner());

  // Loading is over and there is still nothing to show: an error state with a
  // way out, never a skeleton that waits for data that is not coming.
  if (error || !(isLoading || tierConfig)) {
    return (
      <div className="container mx-auto px-4 py-8">
        <BillingHeader />
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <p>
              {isProviderRateLimitedError(error)
                ? t("billing.page.rateLimited")
                : t("billing.page.loadError")}
            </p>
            <Button onClick={() => refreshMembership()} size="sm" type="button" variant="outline">
              {t("billing.page.retry")}
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // The dashboard stays while a Plan change is accepted: its dialog is open, and
  // has to be there to show a price that changed.
  if ((isLoading && !isChangingPlan) || !tierConfig) {
    return (
      <div className="container mx-auto px-4 py-8">
        <BillingHeader />
        <div className="space-y-6">
          {/* Main Content Skeleton */}
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <Skeleton className="h-6 w-32" />
                  <Skeleton className="h-4 w-64" />
                </div>
                <Skeleton className="h-6 w-16" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <Skeleton className="h-4 w-48" />
                <div className="flex gap-2">
                  <Skeleton className="h-10 w-32" />
                  <Skeleton className="h-10 w-32" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Usage Metrics Skeleton */}
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-4 w-48" />
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {SKELETON_ITEMS_COUNT.map((i) => (
                  <div className="space-y-2" key={i}>
                    <div className="flex justify-between">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-4 w-16" />
                    </div>
                    <Skeleton className="h-2 w-full" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const handleUpgrade = async (tierId: string, billingPeriod: "monthly" | "yearly") => {
    try {
      await upgradeToTier(tierId, billingPeriod);
    } catch {
      // The Membership context reports checkout errors.
    }
  };

  const handleManageBilling = async () => {
    try {
      await openBillingPortal(window.location.href);
    } catch {
      // Error is handled by the openBillingPortal function's internal error handling
    }
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <BillingHeader />

      {/* What changes at renewal, with a way to keep the current terms */}
      <PendingPlanChangeNotice />

      {/* Main Dashboard */}
      <BillingDashboard
        currentTier={currentTier}
        isLoading={isLoading}
        meters={meters}
        onManageBilling={handleManageBilling}
        onUpgrade={handleUpgrade}
        orders={orders}
        storageUsage={storageUsage}
        subscriptions={subscriptions}
        tierConfig={tierConfig}
      />
    </div>
  );
}
