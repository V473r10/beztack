import { Building2, Crown, Sparkles, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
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
} satisfies Record<MembershipTier, unknown>;

/** One brand color per tier, so the four read apart in both modes; text on celeste and sun is navy. */
const tierColors = {
  free: "border-transparent bg-secondary text-secondary-foreground",
  basic: "border-transparent bg-celeste text-navy",
  pro: "border-transparent bg-sun text-navy",
  ultimate: "border-rule bg-tile text-tile-foreground",
} satisfies Record<MembershipTier, string>;

export function MembershipBadge({
  tier,
  variant = "default",
  size = "md",
  showIcon = true,
  className,
}: MembershipBadgeProps) {
  const { t } = useTranslation();
  const Icon = tierIcons[tier];

  if (!(tier in tierIcons)) {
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
