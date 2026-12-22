import { Building2, Crown, Sparkles, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MembershipTier } from "@/types/membership";

export type MembershipBadgeProps = {
  tier: MembershipTier;
  variant?: "default" | "secondary" | "outline";
  size?: "sm" | "md" | "lg";
  showIcon?: boolean;
  className?: string;
};

const tierIcons = {
  free: Sparkles,
  basic: Users,
  pro: Crown,
  ultimate: Building2,
};

/** One brand color per tier, so the four read apart in both modes; text on celeste and sun is navy. */
const tierColors = {
  free: "border-transparent bg-secondary text-secondary-foreground",
  basic: "border-transparent bg-celeste text-navy",
  pro: "border-transparent bg-sun text-navy",
  ultimate: "border-rule bg-tile text-tile-foreground",
};

const tierKeys = ["free", "basic", "pro", "ultimate"] as const;

export function MembershipBadge({
  tier,
  variant = "default",
  size = "md",
  showIcon = true,
  className,
}: MembershipBadgeProps) {
  const { t } = useTranslation();
  const Icon = tierIcons[tier];

  if (!tierKeys.includes(tier)) {
    return null;
  }

  const sizeClasses = {
    sm: "h-5 px-2 text-xs",
    md: "h-6 px-2.5 text-sm",
    lg: "h-7 px-3 text-sm",
  };

  const iconSizes = {
    sm: "h-3 w-3",
    md: "h-3.5 w-3.5",
    lg: "h-4 w-4",
  };

  const customStyle = variant === "default" ? tierColors[tier] : "";

  return (
    <Badge
      className={cn(
        sizeClasses[size],
        customStyle,
        "inline-flex items-center gap-1.5 font-medium",
        className,
      )}
      variant={variant}
    >
      {showIcon && Icon && <Icon className={iconSizes[size]} />}
      {t(`membership.tiers.${tier}`)}
    </Badge>
  );
}

export type MembershipStatusProps = {
  tier: MembershipTier;
  isActive: boolean;
  expiresAt?: Date;
  className?: string;
};

export function MembershipStatus({ tier, isActive, expiresAt, className }: MembershipStatusProps) {
  const { t } = useTranslation();

  if (!tierKeys.includes(tier)) {
    return null;
  }

  const getStatusColor = () => {
    if (!isActive) {
      return "destructive";
    }
    if (expiresAt && expiresAt < new Date()) {
      return "destructive";
    }
    if (tier === "free") {
      return "secondary";
    }
    return "default";
  };

  const getStatusText = () => {
    if (!isActive) {
      return t("membership.status.inactive");
    }
    if (expiresAt && expiresAt < new Date()) {
      return t("membership.status.expired");
    }
    return t("membership.status.active");
  };

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <MembershipBadge tier={tier} />
      <Badge
        className="h-5 px-2 text-xs"
        variant={getStatusColor() as "default" | "destructive" | "outline" | "secondary"}
      >
        {getStatusText()}
      </Badge>
      {expiresAt && isActive && expiresAt > new Date() && (
        <span className="text-muted-foreground text-xs">
          {t("membership.renews", { date: formatDate(expiresAt) })}
        </span>
      )}
      {expiresAt && !isActive && expiresAt > new Date() && (
        <span className="text-muted-foreground text-xs">
          {t("membership.keepsUntil", { date: formatDate(expiresAt) })}
        </span>
      )}
    </div>
  );
}
