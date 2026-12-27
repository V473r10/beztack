import { CircleAlert, CircleCheck, CircleHelp, CirclePause, CircleX, Clock } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { periodEndKeyOf, type PlanStatus } from "@/lib/current-plan";
import { formatDate } from "@/lib/format";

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

/** When the paid period ends, and what happens then. */
export function PlanPeriodEnd({
  status,
  periodEnd,
}: {
  status: PlanStatus;
  periodEnd: Date | string;
}) {
  const { t } = useTranslation();
  return (
    <p className="text-muted-foreground text-sm">
      {t(periodEndKeyOf(status, periodEnd), {
        date: formatDate(periodEnd, { dateStyle: "long" }),
      })}
    </p>
  );
}
