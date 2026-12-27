import { useTranslation } from "react-i18next";
import { env } from "@/env";

type DemoEmailHintProps = {
  /** The email input references it with `aria-describedby`. */
  id?: string;
};

/**
 * The live demo's payment sandbox validates the email's domain, so addresses
 * like `you@test.test` cannot buy. Shown only in demo mode (docs/demo.md).
 */
export function DemoEmailHint({ id }: DemoEmailHintProps) {
  const { t } = useTranslation();

  if (!env.VITE_DEMO_MODE) {
    return null;
  }

  return (
    <p className="text-muted-foreground text-sm" id={id} role="note">
      {t("auth.signUp.demoEmailHint")}
    </p>
  );
}
