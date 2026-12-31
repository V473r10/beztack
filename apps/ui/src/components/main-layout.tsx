import { Outlet, useLocation } from "react-router";
import { env } from "@/env";
import { cn } from "@/lib/utils";
import { AppSidebar } from "./app-sidebar";
import { CommandPaletteProvider } from "./command-palette";
import { SiteHeader } from "./site-header";
import { TourProvider } from "./tour";
import { SidebarInset, SidebarProvider } from "./ui/sidebar";

export const MainLayout = () => {
  const location = useLocation();
  const { pathname } = location;

  const handleTourComplete = () => {
    if (pathname === "/") {
      localStorage.setItem("home_tour_completed", "true");
    }
    if (pathname === "/settings") {
      localStorage.setItem("settings_tour_completed", "true");
    }
  };
  return (
    <TourProvider onComplete={handleTourComplete}>
      <CommandPaletteProvider>
        <SidebarProvider
          style={
            {
              "--sidebar-width": "calc(var(--spacing) * 72)",
              "--header-height": "calc(var(--spacing) * 12)",
            } as React.CSSProperties
          }
        >
          <AppSidebar variant="inset" />
          <SidebarInset>
            <SiteHeader />
            {/* The demo banner is pinned to the bottom: leave room to scroll the last control free. */}
            <div className={cn("flex flex-1 flex-col", env.VITE_DEMO_MODE && "pb-16")}>
              <div className="@container/main flex flex-1 flex-col gap-2">
                <Outlet />
              </div>
            </div>
          </SidebarInset>
        </SidebarProvider>
      </CommandPaletteProvider>
    </TourProvider>
  );
};
