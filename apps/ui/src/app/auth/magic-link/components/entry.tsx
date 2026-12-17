import { Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { MAGIC_LINK_PATH, withNext } from "@/lib/auth-redirect";

/** The button's text: signing in and signing up word it differently. */
const LABEL_KEYS = {
  "sign-in": "auth.signIn.magicLink",
  "sign-up": "auth.signUp.magicLink",
} as const;

type MagicLinkEntryProps = {
  /** The page the entry sits on. */
  page: keyof typeof LABEL_KEYS;
};

/** "or" divider and the way to the magic link page, keeping `?next=`. */
export function MagicLinkEntry({ page }: MagicLinkEntryProps) {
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
        <Link to={withNext(MAGIC_LINK_PATH, search)}>
          <Mail aria-hidden="true" className="mr-2 h-4 w-4" />
          {t(LABEL_KEYS[page])}
        </Link>
      </Button>
    </div>
  );
}
