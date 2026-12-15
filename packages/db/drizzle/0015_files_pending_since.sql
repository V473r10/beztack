ALTER TABLE "file" ADD COLUMN "pending_since" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "file_pending_since_idx" ON "file" USING btree ("pending_since") WHERE "file"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "file_trashed_at_idx" ON "file" USING btree ("trashed_at") WHERE "file"."state" = 'trashed';--> statement-breakpoint
UPDATE "file" SET "pending_since" = "created_at" WHERE "state" = 'pending';
