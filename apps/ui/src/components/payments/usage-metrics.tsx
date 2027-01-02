import {
  ArrowUpRight,
  Database,
  OctagonAlert,
  TrendingUp,
  TriangleAlert,
  Users,
  Zap,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { CustomerMeter } from "@/contexts/membership-context";
import type { StorageUsage } from "@/hooks/use-storage-usage";
import { tierName } from "@/lib/current-plan";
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
    <div className="flex min-w-0 flex-col gap-2">
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </p>
      {/* The empty `before` keeps the line as tall as a big number when there is only a dash. */}
      <p className="tabular-nums before:font-display before:text-4xl before:leading-none before:content-['\200b']">
        {current === null ? (
          <span className="text-muted-foreground">
            <span aria-hidden="true">{"—"}</span>
            <span className="sr-only">{t("billing.usage.notMeasured")}</span>
          </span>
        ) : (
          <span className="font-display font-black text-4xl leading-none">{format(current)}</span>
        )}
        <span className="text-muted-foreground">
          {" / "}
          {limit === UNLIMITED_LIMIT ? "∞" : format(limit)}
        </span>
      </p>

      {isMetered ? (
        <>
          <Progress
            aria-label={label}
            className={cn(
              isOverLimit && "bg-destructive/20 *:data-[slot=progress-indicator]:bg-destructive",
            )}
            value={percentage}
          />
          <p className="text-muted-foreground text-xs">
            {t("billing.usage.percentUsed", { percent: percentage.toFixed(0) })}
          </p>
          {isNearLimit || isOverLimit ? <LimitWarning isOver={isOverLimit} /> : null}
        </>
      ) : null}
    </div>
  );
}

/** Near and over the limit differ by icon and text, not only by color. */
function LimitWarning({ isOver }: { isOver: boolean }) {
  const { t } = useTranslation();
  const Icon = isOver ? OctagonAlert : TriangleAlert;
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 font-medium text-xs",
        isOver ? "text-destructive" : "text-foreground",
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {isOver ? t("billing.usage.itemExceeded") : t("billing.usage.itemNear")}
    </p>
  );
}

/** Suggests a bigger plan once any limit is near or exceeded. */
function LimitBanner({ isOver, onUpgrade }: { isOver: boolean; onUpgrade: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-4 border-t-4 pt-4",
        isOver ? "border-destructive" : "border-emphasis",
      )}
    >
      <div className="space-y-1">
        <p className="font-semibold text-sm">
          {isOver ? t("billing.usage.bannerExceeded") : t("billing.usage.bannerNear")}
        </p>
        <p className="text-muted-foreground text-sm">
          {isOver ? t("billing.usage.hintExceeded") : t("billing.usage.hintNear")}
        </p>
      </div>
      <Button onClick={onUpgrade} size="sm" variant={isOver ? "default" : "outline"}>
        {t("billing.usage.upgradePlan")}
        <ArrowUpRight aria-hidden="true" />
      </Button>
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
    // No meter means nobody counts it, which is not the same as zero.
    return { current: meter?.value ?? null, limit: catalogLimit };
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

  const unlimitedLabels = usageData
    .filter((item) => item.limit === UNLIMITED_LIMIT)
    .map((item) => item.label);

  const meteredUsage = usageData.flatMap((item) =>
    item.limit !== UNLIMITED_LIMIT && item.current !== null
      ? [{ current: item.current, limit: item.limit }]
      : [],
  );

  const hasNearLimitUsage = meteredUsage.some(
    (item) => usagePercentage(item.current, item.limit) >= WARNING_THRESHOLD_DEFAULT,
  );

  const hasOverLimitUsage = meteredUsage.some((item) => item.current > item.limit);

  const showsLimitNotices =
    tierConfig.id !== "ultimate" && (hasNearLimitUsage || hasOverLimitUsage);

  return (
    <Card className={cn("w-full", className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-sm">{t("billing.usage.title")}</h2>
          {showsLimitNotices ? (
            <Badge variant={hasOverLimitUsage ? "destructive" : "secondary"}>
              {hasOverLimitUsage ? t("billing.usage.badgeExceeded") : t("billing.usage.badgeNear")}
            </Badge>
          ) : null}
        </div>
        <CardDescription>
          {t("billing.usage.description", {
            plan: tierName(t, tierConfig.id, tierConfig.name),
          })}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-8">
        <div className="grid gap-x-8 gap-y-6 sm:auto-rows-fr sm:grid-cols-2">
          {usageData.map((item) => (
            <UsageItem
              current={item.current}
              format={item.format}
              icon={item.icon}
              key={item.key}
              label={item.label}
              limit={item.limit}
            />
          ))}
        </div>

        {showsLimitNotices && onUpgrade ? (
          <LimitBanner isOver={hasOverLimitUsage} onUpgrade={onUpgrade} />
        ) : null}

        {tierConfig.id === "ultimate" && unlimitedLabels.length > 0 ? (
          <p className="text-muted-foreground text-sm">
            {t("billing.usage.unlimitedOnPlan", {
              plan: tierName(t, tierConfig.id, tierConfig.name),
              metrics: unlimitedLabels.join(", "),
            })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
