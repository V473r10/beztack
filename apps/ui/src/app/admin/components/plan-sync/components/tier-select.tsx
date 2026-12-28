import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { TierChoice } from "../types";

/** Chooses the tier a plan gives. Starts empty when `value` is not one of `tiers`. */
export function TierSelect({
  tiers,
  value,
  onChange,
}: {
  tiers: TierChoice[];
  value: string | null;
  onChange: (tier: string) => void;
}) {
  const known = tiers.some((tier) => tier.id === value);
  return (
    <Select onValueChange={onChange} value={known && value ? value : ""}>
      <SelectTrigger aria-label="Tier" size="sm">
        <SelectValue placeholder="Choose the tier" />
      </SelectTrigger>
      <SelectContent>
        {tiers.map((tier) => (
          <SelectItem key={tier.id} value={tier.id}>
            {tier.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
