import { Loader2, MailCheck } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import { MAGIC_LINK_EXPIRY_MINUTES } from "@/lib/magic-link-expiry";
import { AuthFormError } from "../../auth-form-error";
import { useRequestMagicLink } from "../hooks/use-request-magic-link";

type MagicLinkSentProps = {
  email: string;
  /** Back to the form, to send the link somewhere else. */
  onChangeEmail: () => void;
};

/** "Check your email": where the link went, and another link if it doesn't arrive. */
export function MagicLinkSent({ email, onChangeEmail }: MagicLinkSentProps) {
  const { t } = useTranslation();
  const { request, isLoading, error } = useRequestMagicLink();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // This screen replaces the form, and with it the focused submit button:
  // focus the heading so keyboard and screen reader users land on it.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Past the per-email limit the API answers 429; `error` shows that message.
  const resend = async () => {
    // The first link needs no toast (this screen says it); a resend has no other sign.
    if (await request(email)) {
      toast.success(t("auth.magicLink.sent.resent"));
    }
  };

  return (
    <>
      <title>{t("auth.magicLink.sent.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <div className="space-y-1 text-center">
        <MailCheck aria-hidden="true" className="mx-auto mb-2 h-8 w-8 text-primary" />
        <h1
          className="font-semibold text-2xl tracking-tight focus:outline-none"
          ref={headingRef}
          tabIndex={-1}
        >
          {t("auth.magicLink.sent.title")}
        </h1>
        <p className="text-muted-foreground text-sm">
          {t("auth.magicLink.sent.description", { email, minutes: MAGIC_LINK_EXPIRY_MINUTES })}
        </p>
      </div>

      <Card className="w-full">
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-sm">{t("auth.magicLink.sent.spam")}</p>
          <AuthFormError message={error} />
          <Button
            className="w-full"
            disabled={isLoading}
            onClick={resend}
            type="button"
            variant="outline"
          >
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("auth.magicLink.sent.resend")}
          </Button>
        </CardContent>
        <CardFooter className="justify-center">
          <Button
            className="h-auto p-0 text-primary"
            onClick={onChangeEmail}
            type="button"
            variant="link"
          >
            {t("auth.magicLink.sent.changeEmail")}
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
