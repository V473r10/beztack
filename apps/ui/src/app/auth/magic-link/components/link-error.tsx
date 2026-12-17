import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { env } from "@/env";
import { withNext } from "@/lib/auth-redirect";
import { magicLinkError } from "@/lib/magic-link-errors";

type MagicLinkErrorPanelProps = {
  /** The `?error=` the API redirected back with. */
  code: string;
};

/** Why the link signed no one in, and the way forward. */
export function MagicLinkErrorPanel({ code }: MagicLinkErrorPanelProps) {
  const { t } = useTranslation();
  const { search } = useLocation();
  const { messageKey, action } = magicLinkError(code);

  return (
    <>
      <title>{t("auth.magicLink.error.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <div className="space-y-1 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">{t("auth.magicLink.error.title")}</h1>
      </div>

      <Card className="w-full">
        <CardContent className="space-y-4">
          <p className="text-sm" role="alert">
            {t(messageKey)}
          </p>
          <Button asChild className="w-full">
            {action === "sign-in-with-password" ? (
              <Link to={withNext("/auth/sign-in", search)}>
                {t("auth.magicLink.error.signInWithPassword")}
              </Link>
            ) : (
              // Dropping `?error=` shows the form again; `?next=` stays.
              <Link to={withNext("/auth/magic-link", search)}>
                {t("auth.magicLink.error.requestAgain")}
              </Link>
            )}
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
