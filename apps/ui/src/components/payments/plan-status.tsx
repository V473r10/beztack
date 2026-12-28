import { CircleAlert, CircleCheck, CircleHelp, CirclePause, CircleX, Clock } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import type { Subscription } from "@/contexts/membership-context";
import type { PendingPlanChange } from "@/hooks/use-pending-plan-change";
import { periodEndKeyOf, type PlanStatus } from "@/lib/current-plan";
import { formatDate } from "@/lib/format";

/** What the dates need to know about a Pending Plan change. */
export type PlanChangeDate = Pick<PendingPlanChange, "subscriptionId" | "effectiveAt">;

type StatusLook = { icon: LucideIcon; variant: "default" | "secondary" | "destructive" };

/** Statuses differ by icon and text; only an overdue payment takes the error color. */
const STATUS_LOOK: Record<PlanStatus, StatusLook> = {
  adminOverride: { icon: CircleAlert, variant: "secondary" },
  free: { icon: CircleCheck, variant: "secondary" },
  noSubscription: { icon: CircleX, variant: "secondary" },
  active: { icon: CircleCheck, variant: "default" },
  trialing: { icon: Clock, variant: "default" },
  canceling: { icon: Clock, variant: "secondary" },
  canceledWithAccess: { icon: Clock, variant: "secondary" },
  canceled: { icon: CircleX, variant: "secondary" },
  past_due: { icon: CircleAlert, variant: "destructive" },
  paused: { icon: CirclePause, variant: "secondary" },
  pending: { icon: Clock, variant: "secondary" },
  inactive: { icon: CircleX, variant: "secondary" },
  unknown: { icon: CircleHelp, variant: "secondary" },
};

export function PlanStatusBadge({ status }: { status: PlanStatus }) {
  const { t } = useTranslation();
  const { icon: Icon, variant } = STATUS_LOOK[status];

  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {t(`billing.plan.status.${status}`)}
    </Badge>
  );
}

type PlanPeriodEndProps = {
  status: PlanStatus;
  subscription: Subscription;
  pendingPlanChange?: PlanChangeDate | null;
};

/** When the paid period ends, and what happens then. */
export function PlanPeriodEnd({ status, subscription, pendingPlanChange }: PlanPeriodEndProps) {
  const { t } = useTranslation();
  const change = pendingPlanChange?.subscriptionId === subscription.id ? pendingPlanChange : null;
  const periodEnd = change?.effectiveAt ?? subscription.currentPeriodEnd;
  const key = periodEnd
    ? periodEndKeyOf(status, periodEnd, { changesPlan: change !== null })
    : null;
  if (!(periodEnd && key)) {
    return null;
  }

  return (
    <p className="text-muted-foreground text-sm">
      {t(key, { date: formatDate(periodEnd, { dateStyle: "long" }) })}
    </p>
  );
}
