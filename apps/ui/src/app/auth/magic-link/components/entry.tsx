import { Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { withNext } from "@/lib/auth-redirect";

type MagicLinkEntryProps = {
  /** Button text: signing in and signing up word it differently. */
  labelKey: string;
};

/** "or" divider and the way to the magic link page, keeping `?next=`. */
export function MagicLinkEntry({ labelKey }: MagicLinkEntryProps) {
  const { t } = useTranslation();
  const { search } = useLocation();

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-3 text-muted-foreground text-xs uppercase">
        <span className="h-px flex-1 bg-border" />
        {t("auth.magicLink.or")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <Button asChild className="w-full" variant="outline">
        <Link to={withNext("/auth/magic-link", search)}>
          <Mail aria-hidden="true" className="mr-2 h-4 w-4" />
          {t(labelKey)}
        </Link>
      </Button>
    </div>
  );
}
