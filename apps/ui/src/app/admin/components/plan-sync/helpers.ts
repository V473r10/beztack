import { majorToMinor } from "@beztack/payments/money";
import { ApiError } from "@/lib/api-client";
import { formatBytes } from "@/lib/format";
import type { DbPlan, EditState, QuotaChangePreview, SyncedPlanView } from "./types";

export function planToEditState(plan: DbPlan): EditState {
  return {
    canonicalTierId: plan.canonicalTierId,
    displayName: plan.displayName,
    description: plan.description ?? "",
    features: (plan.features ?? []).join("\n"),
    limits: plan.limits ? JSON.stringify(plan.limits, null, 2) : "{}",
    permissions: (plan.permissions ?? []).join("\n"),
    displayOrder: plan.displayOrder,
    highlighted: plan.highlighted ?? false,
    soon: plan.soon,
    visible: plan.visible ?? true,
  };
}

export function getPlanDisplayName(view: SyncedPlanView): string {
  if (view.localPlan) {
    return view.localPlan.displayName;
  }
  if (view.remoteProduct) {
    return view.remoteProduct.name;
  }
  return "Unknown Plan";
}

export function getPlanKey(view: SyncedPlanView): string {
  if (view.localPlan) {
    return view.localPlan.id;
  }
  if (view.remoteProduct) {
    return `remote-${view.remoteProduct.id}`;
  }
  return `unknown-${Math.random()}`;
}

/**
 * The price an App admin typed in a form (`"9.99"`, in the plan's currency) as
 * the integer minor units the API takes (ADR 0007). `null` when it is not a
 * positive amount or the currency is not an ISO 4217 code.
 */
export function priceInputToMinorUnits(input: string, currency: string): number | null {
  const major = Number.parseFloat(input);
  if (!(Number.isFinite(major) && major > 0)) {
    return null;
  }
  try {
    const minor = majorToMinor(major, currency.trim().toUpperCase(), {
      rounding: "half-away-from-zero",
    });
    return minor > 0 ? minor : null;
  } catch {
    return null;
  }
}

/**
 * The preview a plan update answers when it lowers a tier's storage
 * contribution (a smaller `storageBytes`, or a move to another tier) and was
 * not confirmed, or `null` for any other failure.
 */
export function quotaChangePreview(error: unknown): QuotaChangePreview | null {
  if (!(error instanceof ApiError) || error.statusCode !== 409) {
    return null;
  }
  const data = error.data as { code?: unknown; preview?: QuotaChangePreview } | undefined;
  return data?.code === "storage_quota_confirmation_required" && data.preview ? data.preview : null;
}

/** What a Storage quota change's preview means, for the App admin to confirm. */
export function quotaChangeWarning(preview: QuotaChangePreview, locale?: string): string {
  const count = preview.owners.length;
  if (count === 0) {
    return "No File owner would go over their storage quota.";
  }
  const owners = count === 1 ? "1 File owner" : `${count} File owners`;
  return `${owners} would go over their storage quota, by ${formatBytes(preview.excessBytes, locale)} in total.`;
}
