CREATE TABLE "file_storage_overage" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"read_only_at" timestamp with time zone NOT NULL,
	"trash_at" timestamp with time zone NOT NULL,
	"consumes_allowance" boolean NOT NULL,
	"ended_at" timestamp with time zone,
	"notices" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "file_storage_overage_active_uidx" ON "file_storage_overage" USING btree ("owner_type","owner_id") WHERE "file_storage_overage"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "file_storage_overage_owner_idx" ON "file_storage_overage" USING btree ("owner_type","owner_id","read_only_at");