import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { Toaster } from "sonner";
import { LanguageSelector } from "@/components/language-selector";
import { env } from "@/env";
import { cn } from "@/lib/utils";
import { DemoTryPanel } from "./demo-try-panel";

type AuthLayoutProps = {
  className?: string;
};

const AuthLayout = ({ className }: AuthLayoutProps) => {
  const { t } = useTranslation();
  const appName = env.VITE_APP_NAME;
  return (
    <div className="flex min-h-screen">
      {/* Brand panel. It holds no heading: each page owns its single h1. */}
      <div className="tile hidden w-1/2 min-w-0 flex-col justify-between gap-8 p-12 lg:flex">
        <div className="space-y-4">
          <p className="wrap-anywhere font-black font-display text-7xl leading-none">{appName}</p>
          <p className="max-w-md text-lg text-muted-foreground">{t("auth.brand.tagline")}</p>
        </div>
        <DemoTryPanel variant="brand" />
        <p className="text-muted-foreground text-sm">
          {t("common.footer", { year: new Date().getFullYear(), appName })}
        </p>
      </div>

      {/* Main content. The language selector has a row of its own, so it never covers a long name. */}
      <div className="flex w-full min-w-0 flex-col p-8 lg:w-1/2">
        <div className="flex justify-end">
          <LanguageSelector />
        </div>
        <div className="flex flex-1 items-center justify-center pt-4 pb-8">
          <div className={cn("w-full max-w-md space-y-8", className)}>
            <p className="wrap-anywhere text-center font-black font-display text-5xl leading-none lg:hidden">
              {appName}
            </p>
            <Outlet />
            <div className="lg:hidden">
              <DemoTryPanel variant="compact" />
            </div>
          </div>
        </div>
      </div>
      <Toaster />
    </div>
  );
};

export default AuthLayout;
