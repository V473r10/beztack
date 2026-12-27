import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import { AuthHeader } from "../auth-header";
import { MagicLinkErrorPanel } from "./components/link-error";
import { MagicLinkRequestForm } from "./components/request-form";
import { PasswordSignInButton } from "./components/password-sign-in-button";
import { MagicLinkSent } from "./components/sent";

/**
 * Sign-in by email link: the request form, then "check your email". The API
 * also sends failed links back here with `?error=` (its `errorCallbackURL`).
 */
export default function MagicLink() {
  const { t } = useTranslation();
  const { search } = useLocation();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const errorCode = new URLSearchParams(search).get("error");

  if (errorCode) {
    return <MagicLinkErrorPanel code={errorCode} />;
  }

  if (sentTo) {
    return <MagicLinkSent email={sentTo} onChangeEmail={() => setSentTo(null)} />;
  }

  return (
    <>
      <title>{t("auth.magicLink.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <AuthHeader description={t("auth.magicLink.description")} title={t("auth.magicLink.title")} />

      <Card className="w-full">
        <CardContent>
          <MagicLinkRequestForm onSent={setSentTo} />
        </CardContent>
        <CardFooter className="justify-center">
          <PasswordSignInButton className="h-auto p-0 text-primary" variant="link" />
        </CardFooter>
      </Card>
    </>
  );
}
