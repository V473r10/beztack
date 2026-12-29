import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { BillingPeriod } from "./pricing-actions";

/** Ruled like the tabs: the picked period gets the emphasis underline. */
const ITEM_CLASS =
  "-mb-px h-10 rounded-none border-transparent border-b-3 px-5 text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:border-emphasis data-[state=on]:bg-transparent data-[state=on]:font-semibold data-[state=on]:text-foreground";

type BillingPeriodSwitchProps = {
  value: BillingPeriod;
  onValueChange: (period: BillingPeriod) => void;
  /** The most a yearly plan saves; nothing shows for 0. */
  savingsPercent: number;
};

export function BillingPeriodSwitch({
  value,
  onValueChange,
  savingsPercent,
}: BillingPeriodSwitchProps) {
  const { t } = useTranslation();

  return (
    <ToggleGroup
      aria-label={t("billing.planChange.billingPeriod")}
      className="border-b"
      onValueChange={(next) => {
        // Radix sends "" when the pressed item is clicked again: keep the current period.
        if (next === "monthly" || next === "yearly") {
          onValueChange(next);
        }
      }}
      type="single"
      value={value}
    >
      <ToggleGroupItem className={ITEM_CLASS} value="monthly">
        {t("billing.monthly")}
      </ToggleGroupItem>
      <ToggleGroupItem className={ITEM_CLASS} value="yearly">
        {t("billing.yearly")}
        {savingsPercent > 0 && (
          <Badge className="border-transparent bg-sun text-navy">{`-${savingsPercent}%`}</Badge>
        )}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
