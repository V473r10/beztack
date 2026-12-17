import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { SIGN_IN_PATH, withNext } from "@/lib/auth-redirect";

type PasswordSignInButtonProps = Pick<ComponentProps<typeof Button>, "className" | "variant">;

/** The way back to the password sign-in, keeping `?next=`. */
export function PasswordSignInButton({ className, variant }: PasswordSignInButtonProps) {
  const { t } = useTranslation();
  const { search } = useLocation();

  return (
    <Button asChild className={className} variant={variant}>
      <Link to={withNext(SIGN_IN_PATH, search)}>{t("auth.magicLink.signInWithPassword")}</Link>
    </Button>
  );
}
