import type { TFunction } from "i18next";
import { Loader2, ShieldAlert, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useMembership } from "@/contexts/membership-context";
import { useActiveOrganization } from "@/hooks/use-organizations";

function getTargetLabel(
  options: {
    activeOrganizationName?: string;
    target: { type: "user" | "organization"; id: string };
  },
  t: TFunction,
): string {
  if (options.target.type === "organization") {
    return (
      options.activeOrganizationName ||
      t("adminOverride.targetOrganization", { id: options.target.id })
    );
  }

  return t("adminOverride.targetUser");
}

/**
 * A strip docked above the whole app while an App admin has an Admin tier override. It takes its own
 * space, so it never covers the page: `--top-strip` (index.css) tells pinned elements how far down
 * to start. On phones it scrolls away with the header; from `md` up it stays in view.
 */
export function AdminTierOverrideBanner() {
  const { t } = useTranslation();
  const { data: activeOrganization } = useActiveOrganization();
  const { adminTierOverride, clearAdminTierOverride, isAppAdmin, isClearingAdminTierOverride } =
    useMembership();

  if (!(isAppAdmin && adminTierOverride)) {
    return null;
  }

  const targetLabel = getTargetLabel(
    {
      activeOrganizationName:
        adminTierOverride.target.type === "organization" &&
        activeOrganization?.id === adminTierOverride.target.id
          ? activeOrganization?.name
          : undefined,
      target: adminTierOverride.target,
    },
    t,
  );
  const tierLabel = t(`membership.tiers.${adminTierOverride.tier}`);
  const cadenceLabel = adminTierOverride.billingCadence
    ? ` ${t(`adminOverride.cadence.${adminTierOverride.billingCadence}`)}`
    : "";
  // Split around the target, which gets its own element so that a long name can be shortened.
  const [summaryStart, summaryEnd] = t("adminOverride.summary", {
    plan: `${tierLabel}${cadenceLabel}`,
    target: "\0",
  }).split("\0");

  return (
    <aside
      aria-labelledby="admin-tier-override-label"
      className="z-30 flex items-center gap-3 tile border-emphasis border-b-2 px-4 py-2 text-sm md:sticky md:top-0 md:h-(--top-strip) md:py-0 lg:px-6"
      data-slot="admin-tier-override-banner"
    >
      <ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-emphasis" />
      <p className="min-w-0 flex-1 break-words leading-5 md:line-clamp-2">
        <span className="font-semibold text-emphasis" id="admin-tier-override-label">
          {t("adminOverride.active")}
        </span>{" "}
        <span className="font-medium">
          {summaryStart}
          <span
            className="md:inline-block md:max-w-48 md:truncate md:align-bottom lg:max-w-md"
            title={targetLabel}
          >
            {targetLabel}
          </span>
          {summaryEnd}
        </span>{" "}
        <span className="text-muted-foreground">{t("adminOverride.unchanged")}</span>
      </p>
      <Button
        className="shrink-0"
        disabled={isClearingAdminTierOverride}
        onClick={clearAdminTierOverride}
        size="sm"
        type="button"
        variant="outline"
      >
        {isClearingAdminTierOverride ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <XCircle className="size-3.5" />
        )}
        <span className="hidden sm:inline">{t("adminOverride.clear")}</span>
        <span className="sm:hidden">{t("adminOverride.clearShort")}</span>
      </Button>
    </aside>
  );
}
