# A Storage overage restricts Files before it trashes them

When a Downgrade or a cancellation leaves a File owner over its Storage quota, the File owner enters a Storage overage. New uploads stop at once. After a grace period (30 days by default, set per tier in the Pricing catalog), the File owner's Files become read-only, and Public Files answer with a placeholder instead of their content. Members can still view, download, export and delete Files, so getting back under the quota is always possible, and the restriction lifts as soon as they do or upgrade. If the File owner is still over the quota 180 days after the overage started, Beztack trashes its newest Files until it is back under the quota. They stay restorable for the usual retention period, and the File owner is warned 30 days, 7 days and 1 day before. The grace period is an allowance of 30 days of overage per rolling 12 months, not a reset with each Downgrade. An owner who cycles between tiers gets one grace period, then goes straight to read-only.

The abuse this stops: paying for one month of a large tier, uploading heavily, downgrading, and keeping the storage, and the free public serving, indefinitely. Real customers lose no data by surprise. The abuser loses the free CDN as soon as the grace period ends, and the storage cost has an end date.

## Considered Options

- **Keep Files forever and only refuse uploads.** It is the friendliest, but it makes one paid month buy free storage and serving for life.
- **Block a Downgrade or cancellation until the File owner is under the quota.** It stops the abuse at the source, but it makes leaving a paid tier hard, which is hostile to customers and at odds with consumer rules on easy cancellation.
- **Delete or trash Files as soon as the grace period ends.** It ends the storage cost quickly, but a customer who misses one email loses data.

## Consequences

- Each File kind also caps how many Files one File owner may keep, separately from bytes. Millions of tiny Files cost the File registry and storage operations even under the byte quota.
- Each File kind also caps how many Pending Files one File owner may have at a time (50 by default). The File registry counts them, so a script that keeps requesting uploads is stopped within seconds without new infrastructure. A request-rate limiter waits until the API has a shared store, because an in-memory counter does not hold across Vercel's function instances.
- Overage notices go out through `@beztack/email` at the start of the overage, a few days before the grace period ends, and before any Files are trashed.
