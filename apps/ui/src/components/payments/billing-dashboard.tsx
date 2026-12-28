import { isCurrentSubscription } from "@beztack/payments/subscription";
import { ArrowUpRight, CircleAlert, CircleCheck, Clock, CreditCard, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CustomerMeter, Order, Subscription } from "@/contexts/membership-context";
import type { StorageUsage } from "@/hooks/use-storage-usage";
import { subscriptionStatusOf, tierName } from "@/lib/current-plan";
import { formatDate, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MembershipTier, MembershipTierConfig } from "@/types/membership";
import { CurrentPlanTile } from "./current-plan-tile";
import { type PlanChangeDate, PlanPeriodEnd, PlanStatusBadge } from "./plan-status";
import { UpgradeDialog } from "./upgrade-dialog";
import { UsageMetrics } from "./usage-metrics";

export type BillingDashboardProps = {
  subscriptions?: Subscription[];
  orders?: Order[];
  meters?: CustomerMeter[];
  /** Files storage usage against the Storage quota; absent while unknown. */
  storageUsage?: StorageUsage;
  currentTier: MembershipTier;
  tierConfig: MembershipTierConfig;
  /** How often the Current plan is charged; without it the tile shows no price. */
  billingCadence?: "monthly" | "yearly" | null;
  /** An App admin set the tier, whatever the Subscriptions say. */
  hasAdminOverride?: boolean;
  /** With one, the Current plan ends at renewal instead of renewing. */
  pendingPlanChange?: PlanChangeDate | null;
  onUpgrade?: (tierId: string, billingPeriod: "monthly" | "yearly") => void;
  onManageBilling?: () => void;
  isLoading?: boolean;
  className?: string;
};

type SubscriptionCardProps = {
  subscription: Subscription;
  pendingPlanChange?: PlanChangeDate | null;
  onManage?: () => void;
  onUpgrade?: () => void;
};

function SubscriptionCard({
  subscription,
  pendingPlanChange,
  onManage,
  onUpgrade,
}: SubscriptionCardProps) {
  const { t } = useTranslation();
  const status = subscriptionStatusOf(subscription);
  const isActive = subscription.status === "active";
  const inGracePeriod = subscription.status === "canceled" && isCurrentSubscription(subscription);
  const tier = subscription.metadata?.tier?.toString();

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-lg leading-none">
          {tier
            ? t("billing.dashboard.subscription.planName", { tier: tierName(t, tier) })
            : (subscription.productName ?? t("billing.dashboard.subscription.title"))}
        </h2>
        <PlanStatusBadge status={status} />
      </CardHeader>

      <CardContent className="space-y-1 text-sm">
        <PlanPeriodEnd
          pendingPlanChange={pendingPlanChange}
          status={status}
          subscription={subscription}
        />
        <p className="text-muted-foreground">
          {t("billing.dashboard.subscription.started")}
          {": "}
          {subscription.createdAt ? formatDate(subscription.createdAt, { dateStyle: "long" }) : "—"}
        </p>
      </CardContent>

      <CardFooter className="flex-wrap gap-2">
        {onManage && (
          <Button onClick={onManage} size="sm" variant="outline">
            <Settings aria-hidden="true" />
            {t("billing.dashboard.subscription.manage")}
          </Button>
        )}
        {onUpgrade && (isActive || inGracePeriod) && (
          <Button onClick={onUpgrade} size="sm">
            <ArrowUpRight aria-hidden="true" />
            {t("billing.dashboard.subscription.upgrade")}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

type OrderHistoryProps = {
  orders: Order[];
};

type OrderLook = { icon: LucideIcon; variant: "default" | "secondary" | "destructive" };

const DEFAULT_ORDER_LOOK: OrderLook = { icon: CircleAlert, variant: "secondary" };

const ORDER_LOOK: Record<string, OrderLook | undefined> = {
  completed: { icon: CircleCheck, variant: "default" },
  pending: { icon: Clock, variant: "secondary" },
  failed: { icon: CircleAlert, variant: "destructive" },
};

function OrderRow({ order }: { order: Order }) {
  const { t } = useTranslation();
  const status = order.status || "unknown";
  const { icon: Icon, variant } = ORDER_LOOK[status] ?? DEFAULT_ORDER_LOOK;
  const tier = order.metadata?.tier?.toString();

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
      <div className="space-y-1">
        <p className="font-medium">
          {tier
            ? t("billing.dashboard.subscription.planName", { tier: tierName(t, tier) })
            : t("billing.dashboard.orders.order")}
        </p>
        <p className="text-muted-foreground text-sm">
          {order.createdAt ? formatDate(order.createdAt) : t("billing.dashboard.notAvailable")}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-medium tabular-nums">
          {formatPrice(order.totalAmount, order.currency)}
        </span>
        <Badge variant={variant}>
          <Icon aria-hidden="true" />
          {t(`billing.dashboard.orders.status.${status}`, {
            defaultValue: status.charAt(0).toUpperCase() + status.slice(1),
          })}
        </Badge>
      </div>
    </li>
  );
}

export function OrderHistory({ orders }: OrderHistoryProps) {
  const { t } = useTranslation();

  return (
    <Card>
      <CardContent>
        {orders.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("billing.dashboard.orders.empty")}</p>
        ) : (
          <ul className="divide-y">
            {orders.map((order) => (
              <OrderRow key={order.id} order={order} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function BillingDashboard({
  subscriptions = [],
  orders = [],
  meters = [],
  storageUsage,
  currentTier,
  tierConfig,
  billingCadence = null,
  hasAdminOverride = false,
  pendingPlanChange,
  onUpgrade,
  onManageBilling,
  isLoading = false,
  className,
}: BillingDashboardProps) {
  const { t } = useTranslation();
  const [showUpgradeDialog, setShowUpgradeDialog] = useState(false);

  const handleUpgrade = (tierId: string, billingPeriod: "monthly" | "yearly") => {
    onUpgrade?.(tierId, billingPeriod);
    setShowUpgradeDialog(false);
  };

  const handleManageBilling = () => {
    if (onManageBilling) {
      onManageBilling();
    } else {
      toast(t("billing.dashboard.manageBillingError"));
    }
  };

  return (
    <>
      <div className={cn("space-y-8", className)}>
        <div className="grid gap-8 lg:grid-cols-5 lg:gap-0">
          <CurrentPlanTile
            billingCadence={billingCadence}
            hasAdminOverride={hasAdminOverride}
            isLoading={isLoading}
            onChangePlan={() => setShowUpgradeDialog(true)}
            onManageBilling={handleManageBilling}
            pendingPlanChange={pendingPlanChange}
            subscriptions={subscriptions}
            tier={currentTier}
            tierConfig={tierConfig}
          />
          <UsageMetrics
            className="lg:col-span-3 lg:pl-6"
            meters={meters}
            onUpgrade={() => setShowUpgradeDialog(true)}
            storageUsage={storageUsage}
            tierConfig={tierConfig}
          />
        </div>

        <Tabs className="gap-6" defaultValue="subscriptions">
          <TabsList>
            <TabsTrigger value="subscriptions">
              {t("billing.dashboard.tabs.subscriptions")}
            </TabsTrigger>
            <TabsTrigger value="orders">{t("billing.dashboard.tabs.orders")}</TabsTrigger>
          </TabsList>

          <TabsContent className="space-y-6" value="subscriptions">
            {subscriptions.length > 0 ? (
              subscriptions.map((subscription) => (
                <SubscriptionCard
                  key={subscription.id}
                  onManage={handleManageBilling}
                  onUpgrade={() => setShowUpgradeDialog(true)}
                  pendingPlanChange={pendingPlanChange}
                  subscription={subscription}
                />
              ))
            ) : (
              <Card>
                <CardContent className="flex flex-col items-start gap-4">
                  <p className="text-muted-foreground text-sm">
                    {t("billing.dashboard.noActiveSubscriptions")}
                  </p>
                  <Button onClick={() => setShowUpgradeDialog(true)}>
                    <CreditCard aria-hidden="true" />
                    {t("billing.dashboard.choosePlan")}
                  </Button>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="orders">
            <OrderHistory orders={orders} />
          </TabsContent>
        </Tabs>
      </div>

      {/* Upgrade Dialog */}
      <UpgradeDialog
        currentTier={currentTier}
        isLoading={isLoading}
        onOpenChange={setShowUpgradeDialog}
        onUpgrade={handleUpgrade}
        open={showUpgradeDialog}
      />
    </>
  );
}
