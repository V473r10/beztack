import { FlaskConical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { env } from "@/env";

/**
 * Tells visitors of the public live demo (docs/demo.md) that payments are
 * sandbox only and the data is wiped. Pinned to the bottom edge so it never
 * moves the layout or collides with the Admin tier override banner on top.
 */
export function DemoBanner() {
  const { t } = useTranslation();

  if (!env.VITE_DEMO_MODE) {
    return null;
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-2 pb-2"
      role="status"
    >
      <div
        data-slot="demo-banner"
        className="pointer-events-auto flex items-center gap-2 tile border border-emphasis px-4 py-1.5 text-sm shadow-lg"
      >
        <FlaskConical className="size-4 shrink-0 text-emphasis" />
        <span>
          <span className="font-semibold text-emphasis">{t("demo.banner.label")}</span>{" "}
          {t("demo.banner.message")}
        </span>
      </div>
    </div>
  );
}
