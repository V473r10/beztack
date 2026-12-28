import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePlanSave } from "../hooks";
import type { DbPlan, TierChoice } from "../types";
import { QuotaConfirmDialog } from "./quota-confirm-dialog";
import { TierSelect } from "./tier-select";

/** Corrects a plan's tier alone, which works while the plan is out of sync. */
export function TierCorrection({ plan, tiers }: { plan: DbPlan; tiers: TierChoice[] }) {
  const [tier, setTier] = useState(plan.canonicalTierId);
  const planSave = usePlanSave(plan.id);

  return (
    <div className="flex items-center gap-3">
      <QuotaConfirmDialog planSave={planSave} />
      <TierSelect onChange={setTier} tiers={tiers} value={tier} />
      <Button
        disabled={planSave.isPending || tier === plan.canonicalTierId}
        onClick={() => planSave.save({ canonicalTierId: tier })}
        size="sm"
        type="button"
        variant="outline"
      >
        Save tier
      </Button>
    </div>
  );
}
