/**
 * The billing changes that move a File owner's Storage quota, and the one
 * recalculation each runs (ADR 0010). Each is wired where the change itself
 * is made, so no route calls these by hand: `projectSubscriptionProviderEvent`
 * (webhooks that project a Subscription: a Downgrade at renewal, a
 * cancellation or unpaid period ending, a revocation), `applyAdminTierOverride`
 * and `clearAdminTierOverride`, and the plan PATCH route for a Pricing catalog
 * edit. A Membership that lapses on its date with no event is caught by the
 * daily overage step.
 *
 * A failed recalculation is logged, never thrown: the billing change already
 * happened, and failing its request would make a provider retry a webhook the
 * projection then skips as a duplicate. The next change or upload request
 * for that owner recalculates again.
 */
import type { ContributionChange, FileOwner, QuotaChangePreview } from "@/server/domain/files";

/**
 * Files' production instance, loaded on first use: billing routes import this
 * file, and should not load storage, email and the File registry until a
 * recalculation runs.
 */
async function loadFiles() {
  return (await import("@/server/domain/files")).files;
}

/**
 * Recalculate one File owner whose entitlements changed, such as the target
 * of an Admin tier override set, changed or removed.
 */
export async function recalculateOwnerOverage(owner: FileOwner): Promise<void> {
  try {
    const files = await loadFiles();
    await files.recalculateOverage({ owner, cause: "entitlements" });
  } catch (error) {
    console.error(`Files: could not recalculate the overage of ${owner.type} ${owner.id}`, error);
  }
}

/** Recalculate the File owners a webhook's Membership change touched. */
export async function recalculateAfterMembershipChange(touched: {
  userId?: string | null;
  organizationId?: string | null;
}): Promise<void> {
  if (touched.organizationId) {
    await recalculateOwnerOverage({ type: "organization", id: touched.organizationId });
  }
  if (touched.userId) {
    await recalculateOwnerOverage({ type: "user", id: touched.userId });
  }
}

/** Recalculate every File owner after the Pricing catalog's limits changed. */
export async function recalculateAfterCatalogEdit(): Promise<void> {
  try {
    const files = await loadFiles();
    await files.recalculateAllOverages({ cause: "catalog_edit" });
  } catch (error) {
    console.error("Files: could not recalculate overages after a catalog edit", error);
  }
}

/**
 * The File owners a catalog edit would put over their Storage quota, before
 * it is saved: one preview for all its changes. Unlike a recalculation, a
 * failure is thrown: an edit that cannot be previewed is not saved.
 */
export async function previewCatalogEdit(
  changes: ContributionChange[],
): Promise<QuotaChangePreview> {
  const files = await loadFiles();
  const preview: QuotaChangePreview = { owners: [], excessBytes: 0 };
  for (const change of changes) {
    const part = await files.previewQuotaChange({ change });
    preview.owners.push(...part.owners);
    preview.excessBytes += part.excessBytes;
  }
  return preview;
}
