import { Loader2, MailCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { AuthFormError } from "../../auth-form-error";
import { submitMagicLink } from "../../auth-submissions";

type MagicLinkSentProps = {
  email: string;
  /** Back to the form, to send the link somewhere else. */
  onChangeEmail: () => void;
};

/** "Check your email": where the link went, and another link if it doesn't arrive. */
export function MagicLinkSent({ email, onChangeEmail }: MagicLinkSentProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resend = async () => {
    setIsLoading(true);
    setError(null);
    // The API answers 429 past its per-email limit; that message shows here.
    const failure = await submitMagicLink(
      email,
      { search: location.search, origin: window.location.origin },
      { t },
    );
    setError(failure);
    setIsLoading(false);
    if (!failure) {
      toast.success(t("auth.magicLink.sent.resent"));
    }
  };

  return (
    <>
      <div className="space-y-1 text-center">
        <MailCheck aria-hidden="true" className="mx-auto mb-2 h-8 w-8 text-primary" />
        <h1 className="font-semibold text-2xl tracking-tight">{t("auth.magicLink.sent.title")}</h1>
        <p className="text-muted-foreground text-sm">
          {t("auth.magicLink.sent.description", { email })}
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
