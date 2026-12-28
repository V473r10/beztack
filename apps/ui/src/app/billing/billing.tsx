import { AlertCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  BillingDashboard,
  type BillingDashboardProps,
} from "@/components/payments/billing-dashboard";
import {
  PendingPlanChangeNotice,
  useMembershipPendingPlanChange,
} from "@/components/payments/pending-plan-change-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMembership } from "@/contexts/membership-context";
import { useActiveOrganization } from "@/hooks/use-organizations";
import { type StorageUsageOwner, useStorageUsage } from "@/hooks/use-storage-usage";
import { env } from "@/env";
import { isProviderRateLimitedError } from "@/lib/billing-errors";

const SKELETON_ITEMS = 4;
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
      <h1 className="wrap-anywhere mb-2 pb-1 font-black text-4xl leading-none lg:text-5xl">
        {t("billing.page.title")}
      </h1>
      <p className="text-muted-foreground">{t("billing.page.description")}</p>
    </div>
  );
}

/** The shape of the dashboard: the plan tile, and usage beside it. */
function BillingSkeleton() {
  return (
    <div className="grid gap-8 lg:grid-cols-5 lg:gap-0">
      <Card className="lg:col-span-2" variant="tile">
        <CardHeader>
          <Skeleton className="h-5 w-24" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-12 w-32" />
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-4 w-48 max-w-full" />
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-32" />
        </CardFooter>
      </Card>
      <Card className="lg:col-span-3 lg:pl-6">
        <CardHeader>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-48" />
        </CardHeader>
        <CardContent className="grid gap-8 sm:grid-cols-2">
          {SKELETON_ITEMS_COUNT.map((i) => (
            <div className="space-y-2" key={i}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-28" />
              <Skeleton className="h-[3px] w-full" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

/** Asks for the Pending Plan change only once there is a dashboard to show it on. */
function DashboardWithPendingChange(props: BillingDashboardProps) {
  return <BillingDashboard {...props} pendingPlanChange={useMembershipPendingPlanChange()} />;
}

export default function Billing() {
  const { t } = useTranslation();
  const {
    subscriptions,
    orders,
    meters,
    currentTier,
    tierConfig,
    billingCadence,
    adminTierOverride,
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
          <AlertCircle aria-hidden="true" />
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
        <BillingSkeleton />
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
      <DashboardWithPendingChange
        billingCadence={billingCadence}
        currentTier={currentTier}
        hasAdminOverride={Boolean(adminTierOverride)}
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
