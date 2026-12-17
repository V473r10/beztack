import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import { SIGN_IN_PATH, withNext } from "@/lib/auth-redirect";
import { MagicLinkErrorPanel } from "./components/link-error";
import { MagicLinkRequestForm } from "./components/request-form";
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

  return (
    <>
      {sentTo ? (
        <MagicLinkSent email={sentTo} onChangeEmail={() => setSentTo(null)} />
      ) : (
        <>
          <title>{t("auth.magicLink.pageTitle", { appName: env.VITE_APP_NAME })}</title>
          <div className="space-y-1 text-center">
            <h1 className="font-semibold text-2xl tracking-tight">{t("auth.magicLink.title")}</h1>
            <p className="text-muted-foreground text-sm">{t("auth.magicLink.description")}</p>
          </div>

          <Card className="w-full">
            <CardContent>
              <MagicLinkRequestForm onSent={setSentTo} />
            </CardContent>
            <CardFooter className="justify-center">
              <Button asChild className="h-auto p-0 text-primary" variant="link">
                <Link to={withNext(SIGN_IN_PATH, search)}>
                  {t("auth.magicLink.signInWithPassword")}
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </>
      )}
    </>
  );
}
