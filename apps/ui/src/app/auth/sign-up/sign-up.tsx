import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import { withNext } from "@/lib/auth-redirect";
import { AuthHeader } from "../auth-header";
import { MagicLinkEntry } from "../magic-link/components/entry";
import { SignUpForm } from "./components/form";

export default function SignUp() {
  const { t } = useTranslation();
  const { search } = useLocation();
  return (
    <>
      <title>{t("auth.signUp.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <AuthHeader description={t("auth.signUp.description")} title={t("auth.signUp.title")} />

      <Card className="w-full">
        <CardContent>
          <SignUpForm />
          <MagicLinkEntry page="sign-up" />
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-center gap-2">
          <div className="text-muted-foreground text-sm">
            <span className="mr-1">{t("auth.signUp.hasAccount")}</span>
            <Button asChild className="h-auto p-0 text-primary" variant="link">
              <Link to={withNext("/auth/sign-in", search)}>{t("auth.signUp.signIn")}</Link>
            </Button>
          </div>
        </CardFooter>
      </Card>
    </>
  );
}
