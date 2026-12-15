# A Storage overage restricts Files before it trashes them

A File owner is in a Storage overage while it stores more than its Storage quota. Uploads cannot cause one, because signing an upload link reserves the declared size and promotion checks the real size, both against the quota. Only a drop in the quota can. Every change to what a File owner's entitlements contribute recalculates its usage against its quota in one place, and that is the only way an overage starts or ends. The quota drops at renewal after a Downgrade, at the end of the paid period after a cancellation or an unpaid `past_due` period, at once after a revocation or when an Admin tier override is removed or lowered, and when a seat or a storage add-on is removed.

New uploads stop at once. After a grace period (30 days by default, set per tier in the Pricing catalog), the File owner's Files become read-only, and Public Files answer with a placeholder instead of their content. Members can still view, download, export, trash and purge Files, so getting back under the quota is always possible, and the restriction lifts as soon as they do or the quota rises. If the File owner is still over the quota 180 days after the overage started, Beztack trashes its newest Files until it is back under the quota. They stay restorable for the usual retention period, and the File owner is warned 30 days, 7 days and 1 day before. The grace period is an allowance of 30 days of overage per rolling 12 months, not a reset with each Downgrade. An owner who cycles between tiers gets one grace period, then goes straight to read-only.

The abuse this stops: paying for one month of a large tier, uploading heavily, downgrading, and keeping the storage, and the free public serving, indefinitely. Real customers lose no data by surprise. The abuser loses the free CDN as soon as the grace period ends, and the storage cost has an end date.

## Considered Options

- **Keep Files forever and only refuse uploads.** It is the friendliest, but it makes one paid month buy free storage and serving for life.
- **Block a Downgrade or cancellation until the File owner is under the quota.** It stops the abuse at the source, but it makes leaving a paid tier hard, which is hostile to customers and at odds with consumer rules on easy cancellation.
- **Delete or trash Files as soon as the grace period ends.** It ends the storage cost quickly, but a customer who misses one email loses data.
- **Keep each Membership's old quota until its next renewal when the Pricing catalog lowers it.** It is fairer to existing customers, but it needs a snapshot of the limits on every Membership, which Beztack keeps for no limit today. If that becomes necessary, it should apply to every limit, not just storage.

## Consequences

- Trashed Files count toward the quota until they are purged, so File owners may purge their own Trashed Files, after confirming, to end an overage. Files that Beztack itself trashes at day 180 stop counting, so that step does end the overage. Restoring one of them needs room under the quota.
- Lowering a tier's quota in the Pricing catalog, or removing a seat, first previews how many File owners would go over their quota, or by how much, and saving needs confirmation. An overage caused by a catalog change uses the usual process, but its grace period does not use up the File owner's yearly allowance, because the change was not its doing.
- A Storage allowance never starts an overage. A member past their allowance can only no longer upload.
- Each File kind also caps how many Files one File owner may keep, separately from bytes. Millions of tiny Files cost the File registry and storage operations even under the byte quota.
- Each File kind also caps how many Pending Files one File owner may have at a time (50 by default). Signing an upload link counts them inside the same transaction that adds the `uploading` row, so a script that keeps requesting uploads is stopped within seconds without new infrastructure. A request-rate limiter waits until the API has a shared store, because an in-memory counter does not hold across Vercel's function instances (BZ-151, BZ-152).
- The Storage quota is read from the Pricing catalog's `limits` only. The storage limits hardcoded per tier in `organization/features.get.ts` must go or be derived from it.
- Overage notices go out through `@beztack/email` at the start of the overage, a few days before the grace period ends, and before any Files are trashed.
