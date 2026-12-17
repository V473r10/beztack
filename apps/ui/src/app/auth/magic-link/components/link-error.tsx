import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { env } from "@/env";
import { MAGIC_LINK_PATH, SIGN_IN_PATH, withNext } from "@/lib/auth-redirect";
import { magicLinkError } from "@/lib/magic-link-errors";

type MagicLinkErrorPanelProps = {
  /** The `?error=` the API redirected back with. */
  code: string;
};

/** Why the link signed no one in, and the way forward. */
export function MagicLinkErrorPanel({ code }: MagicLinkErrorPanelProps) {
  const { t } = useTranslation();
  const { search } = useLocation();
  const { titleKey, messageKey, action } = magicLinkError(code);
  const title = t(titleKey);

  return (
    <>
      <title>{t("auth.magicLink.error.pageTitle", { title, appName: env.VITE_APP_NAME })}</title>
      <div className="space-y-1 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">{title}</h1>
      </div>

      <Card className="w-full">
        <CardContent className="space-y-4">
          {/* The API redirects here, so this is a fresh page load: the message is
              read with the page, and a live region would not announce it anyway. */}
          <p className="text-sm">{t(messageKey)}</p>
          <Button asChild className="w-full">
            {action === "sign-in-with-password" ? (
              <Link to={withNext(SIGN_IN_PATH, search)}>
                {t("auth.magicLink.signInWithPassword")}
              </Link>
            ) : (
              // Dropping `?error=` shows the form again; `?next=` stays.
              <Link to={withNext(MAGIC_LINK_PATH, search)}>
                {t("auth.magicLink.error.requestAgain")}
              </Link>
            )}
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
