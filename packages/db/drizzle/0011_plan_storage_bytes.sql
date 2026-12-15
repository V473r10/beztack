-- A tier's storage limit becomes its Storage quota contribution in bytes (ADR 0008, ADR 0010).
--
-- plan.limits used to carry `storage` in gigabytes (GiB), shown by the pricing UI.
-- It now carries `storageBytes`, the one source of the Storage quota:
--   storage = -1 (unlimited)  -> storageBytes = -1
--   storage = N               -> storageBytes = round(N * 1024^3)
-- and `storage` is removed, so no second storage limit is left to drift.
--
-- A row that already has `storageBytes` keeps it, and only loses `storage`.
-- Replaying this file changes nothing: no row has a numeric `storage` after the first run.
-- A row with a non-numeric `storage` keeps it and gets no `storageBytes`, which
-- the Storage quota reads as 0 bytes: fix such a row by hand in the admin plans page.
UPDATE "plan"
SET "limits" = ("limits" - 'storage') || jsonb_build_object(
  'storageBytes',
  CASE
    WHEN ("limits" ->> 'storage')::numeric = -1 THEN -1
    ELSE round(("limits" ->> 'storage')::numeric * 1073741824)
  END
)
WHERE jsonb_typeof("limits" -> 'storage') = 'number'
  AND NOT ("limits" ? 'storageBytes');
--> statement-breakpoint
UPDATE "plan"
SET "limits" = "limits" - 'storage'
WHERE jsonb_typeof("limits" -> 'storage') = 'number'
  AND "limits" ? 'storageBytes';
