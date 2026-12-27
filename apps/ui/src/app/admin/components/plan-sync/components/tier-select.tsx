import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KNOWN_TIER_OPTIONS } from "../constants";

/** Chooses the tier a plan gives. Starts empty when `value` is not a tier buyers can get. */
export function TierSelect({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (tier: string) => void;
}) {
  const known = KNOWN_TIER_OPTIONS.some((tier) => tier.value === value);
  return (
    <Select onValueChange={onChange} value={known && value ? value : ""}>
      <SelectTrigger aria-label="Tier" size="sm">
        <SelectValue placeholder="Choose the tier" />
      </SelectTrigger>
      <SelectContent>
        {KNOWN_TIER_OPTIONS.map((tier) => (
          <SelectItem key={tier.value} value={tier.value}>
            {tier.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
