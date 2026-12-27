import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import { withNext } from "@/lib/auth-redirect";
import { AuthHeader } from "../auth-header";
import { MagicLinkEntry } from "../magic-link/components/entry";
import { SignInForm } from "./components/form";

export default function SignIn() {
  const { t } = useTranslation();
  const { search } = useLocation();
  return (
    <>
      <title>{t("auth.signIn.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <AuthHeader description={t("auth.signIn.description")} title={t("auth.signIn.title")} />

      <Card className="w-full">
        <CardContent>
          <SignInForm />
          <MagicLinkEntry page="sign-in" />
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-center gap-2">
          <div className="text-muted-foreground text-sm">
            <span className="mr-1">{t("auth.signIn.noAccount")}</span>
            <Button asChild className="h-auto p-0 text-primary" variant="link">
              <Link to={withNext("/auth/sign-up", search)}>{t("auth.signIn.signUp")}</Link>
            </Button>
          </div>
        </CardFooter>
      </Card>
    </>
  );
}
