// import { getUsagePercentage, isUsageNearLimit } from "@beztack/payments/client";

import { AlertCircle, ArrowUpRight, Database, TrendingUp, Users, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { CustomerMeter } from "@/contexts/membership-context";
import type { StorageUsage } from "@/hooks/use-storage-usage";
import { formatLimit, formatNumber, STORAGE_BYTES_LIMIT } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MembershipTierConfig } from "@/types/membership";

// Constants
const PERCENTAGE_MAX = 100;
const PERCENTAGE_MIN = 0;
const WARNING_THRESHOLD_DEFAULT = 80;
const UNLIMITED_LIMIT = -1;

export type UsageMetricsProps = {
  meters?: CustomerMeter[];
  /**
   * The File owner's storage usage against its Storage quota, from Files.
   * Absent while it loads or when it could not be read: the storage row then
   * shows no usage rather than a zero it does not know.
   */
  storageUsage?: StorageUsage;
  tierConfig: MembershipTierConfig;
  onUpgrade?: () => void;
  className?: string;
};

type UsageItemProps = {
  label: string;
  /** `null` when the usage is not known. */
  current: number | null;
  limit: number;
  icon: React.ComponentType<{ className?: string }>;
  format?: (value: number) => string;
  warningThreshold?: number;
};

const usageIcons = {
  users: Users,
  [STORAGE_BYTES_LIMIT]: Database,
  apiCalls: Zap,
  organizations: TrendingUp,
  teams: Users,
} as const;

/** Share of `limit` used, capped at 100. A zero limit is full as soon as anything is used. */
function usagePercentage(current: number, limit: number): number {
  if (limit <= 0) {
    return current > 0 ? PERCENTAGE_MAX : PERCENTAGE_MIN;
  }
  return Math.min((current / limit) * PERCENTAGE_MAX, PERCENTAGE_MAX);
}

function UsageItem({
  label,
  current,
  limit,
  icon: Icon,
  format = (value) => formatNumber(value),
  warningThreshold = 80,
}: UsageItemProps) {
  const { t } = useTranslation();
  const isMetered = limit !== UNLIMITED_LIMIT && current !== null;
  const percentage = isMetered ? usagePercentage(current, limit) : PERCENTAGE_MIN;
  const isNearLimit = isMetered && percentage >= warningThreshold;
  const isOverLimit = isMetered && current > limit;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-sm">{label}</span>
        </div>
        <div className="text-right">
          <div className="font-medium text-sm">
            {current === null ? "—" : format(current)} {"/"}{" "}
            {limit === UNLIMITED_LIMIT ? "∞" : format(limit)}
          </div>
          {isMetered && (
            <div className="text-muted-foreground text-xs">
              {t("billing.usage.percentUsed", { percent: percentage.toFixed(0) })}
            </div>
          )}
        </div>
      </div>

      {isMetered && (
        <div className="space-y-2">
          <Progress
            aria-label={label}
            className={cn(
              isOverLimit && "bg-destructive/20",
              isNearLimit && !isOverLimit && "bg-yellow-100 dark:bg-yellow-900/20",
            )}
            value={percentage}
          />

          {(isNearLimit || isOverLimit) && (
            <div
              className={cn(
                "flex items-center gap-1.5 text-xs",
                isOverLimit ? "text-destructive" : "text-yellow-600 dark:text-yellow-400",
              )}
            >
              <AlertCircle className="h-3 w-3" />
              {isOverLimit ? t("billing.usage.itemExceeded") : t("billing.usage.itemNear")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function UsageMetrics({
  meters = [],
  storageUsage,
  tierConfig,
  onUpgrade,
  className,
}: UsageMetricsProps) {
  const { t } = useTranslation();
  // Storage is measured by Files against the Storage quota, which can differ
  // from the tier's catalog limit (an Admin tier override, later seats and
  // add-ons). Other limits still come from Payment provider meters.
  const getUsage = (key: string, catalogLimit: number) => {
    if (key === STORAGE_BYTES_LIMIT) {
      return storageUsage
        ? { current: storageUsage.usedBytes, limit: storageUsage.quotaBytes ?? UNLIMITED_LIMIT }
        : { current: null, limit: catalogLimit };
    }
    const meter = meters.find((m: CustomerMeter) => m.id?.includes(key));
    return { current: meter?.value || 0, limit: catalogLimit };
  };

  const usageData = Object.entries(tierConfig.limits || {}).map(([key, catalogLimit]) => ({
    key,
    label: t(`pricing.limits.${key}`, {
      defaultValue: key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, " $1"),
    }),
    ...getUsage(key, catalogLimit),
    icon: usageIcons[key as keyof typeof usageIcons] || Database,
    format: (value: number) => formatLimit(key, value),
  }));

  const meteredUsage = usageData.flatMap((item) =>
    item.limit !== UNLIMITED_LIMIT && item.current !== null
      ? [{ current: item.current, limit: item.limit }]
      : [],
  );

  const hasNearLimitUsage = meteredUsage.some(
    (item) => usagePercentage(item.current, item.limit) >= WARNING_THRESHOLD_DEFAULT,
  );

  const hasOverLimitUsage = meteredUsage.some((item) => item.current > item.limit);

  return (
    <Card className={cn("w-full", className)}>
      <CardHeader className="space-y-1">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg">{t("billing.usage.title")}</CardTitle>
          {tierConfig.id !== "ultimate" && (hasNearLimitUsage || hasOverLimitUsage) && (
            <Badge className="text-xs" variant={hasOverLimitUsage ? "destructive" : "secondary"}>
              {hasOverLimitUsage ? t("billing.usage.badgeExceeded") : t("billing.usage.badgeNear")}
            </Badge>
          )}
        </div>
        <CardDescription>
          {t("billing.usage.description", { plan: tierConfig.name })}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="space-y-4">
          {usageData.map((item) => (
            <UsageItem
              current={item.current}
              icon={item.icon}
              key={item.key}
              label={item.label}
              format={item.format}
              limit={item.limit}
            />
          ))}
        </div>

        {tierConfig.id !== "ultimate" && (hasNearLimitUsage || hasOverLimitUsage) && onUpgrade && (
          <div
            className={cn(
              "rounded-lg border p-4",
              hasOverLimitUsage
                ? "border-destructive/20 bg-destructive/5"
                : "border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-900/20",
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="font-medium text-sm">
                  {hasOverLimitUsage
                    ? t("billing.usage.bannerExceeded")
                    : t("billing.usage.bannerNear")}
                </div>
                <div className="text-muted-foreground text-xs">
                  {hasOverLimitUsage
                    ? t("billing.usage.hintExceeded")
                    : t("billing.usage.hintNear")}
                </div>
              </div>
              <Button
                className="shrink-0"
                onClick={onUpgrade}
                size="sm"
                variant={hasOverLimitUsage ? "default" : "outline"}
              >
                {t("billing.usage.upgradePlan")}
                <ArrowUpRight className="ml-1 h-3 w-3" />
              </Button>
            </div>
          </div>
        )}

        {tierConfig.id === "ultimate" && (
          <div className="rounded-lg border border-muted bg-muted/30 p-4">
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Database className="h-4 w-4" />
              <span>{t("billing.usage.enterpriseUnlimited")}</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
