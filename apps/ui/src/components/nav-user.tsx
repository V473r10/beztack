import {
  IconCreditCard,
  IconDotsVertical,
  IconLogout,
  IconRefresh,
  IconRoute,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { LanguageSelector } from "@/components/language-selector";
import { CurrentMembershipBadge } from "@/components/payments/current-membership-badge";
import { useTour } from "@/components/tour";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useMembership } from "@/contexts/membership-context";
import { authClient } from "@/lib/auth-client";
import { getInitials } from "@/lib/initials";

export function NavUser() {
  const { data: session } = authClient.useSession();

  const user = {
    name: session?.user?.name ?? "User",
    email: session?.user?.email ?? "",
    avatar: session?.user?.image ?? "",
  };
  const initials = getInitials(user);
  const { t } = useTranslation();
  const { isMobile } = useSidebar();
  const { startTour } = useTour();
  const { isTierUnknown, refreshMembership } = useMembership();

  const navigate = useNavigate();

  const handleStartTour = () => {
    localStorage.setItem("home_tour_completed", "false");
    localStorage.setItem("settings_tour_completed", "false");
    startTour();
  };

  const handleSignOut = async () => {
    await authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          toast.success(t("sidebar.userMenu.signedOut"));
          navigate("/auth/sign-in");
        },
      },
    });
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild className="h-20">
            <SidebarMenuButton
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              size="lg"
            >
              <Avatar className="h-8 w-8 rounded-lg">
                <AvatarImage alt={user.name} src={user.avatar} />
                <AvatarFallback className="rounded-lg bg-primary font-medium text-primary-foreground">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-muted-foreground text-xs">{user.email}</span>
                <div className="mt-1">
                  <CurrentMembershipBadge size="sm" />
                </div>
              </div>
              <IconDotsVertical className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  <AvatarImage alt={user.name} src={user.avatar} />
                  <AvatarFallback className="rounded-lg bg-primary font-medium text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name}</span>
                  <span className="truncate text-muted-foreground text-xs">{user.email}</span>
                  <div className="mt-1">
                    <CurrentMembershipBadge size="sm" />
                  </div>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => navigate("/billing")}>
                <IconCreditCard />
                {t("sidebar.userMenu.billing")}
              </DropdownMenuItem>
              {isTierUnknown ? (
                <DropdownMenuItem onClick={() => refreshMembership()}>
                  <IconRefresh />
                  {t("billing.membershipUnavailable.retry")}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleStartTour}>
              <IconRoute />
              <span>{t("tour.start")}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <LanguageSelector variant="submenu" />
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleSignOut}>
              <IconLogout />
              {t("sidebar.userMenu.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
