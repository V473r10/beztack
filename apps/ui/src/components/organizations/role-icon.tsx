import { Crown, type LucideIcon, Shield, User } from "lucide-react";
import { cn } from "@/lib/utils";

const ROLE_ICONS: Record<string, LucideIcon> = { owner: Crown, admin: Shield };

type RoleIconProps = {
  role: string;
  className?: string;
};

/** The icon of an Organization role. It sits next to the role's name, so it is decoration. */
export function RoleIcon({ role, className }: RoleIconProps) {
  const Icon = ROLE_ICONS[role] ?? User;
  return <Icon aria-hidden="true" className={cn("size-4", className)} />;
}
