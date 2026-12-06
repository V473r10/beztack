CREATE TABLE "file" (
	"id" text PRIMARY KEY NOT NULL,
	"upload_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"uploader_id" text NOT NULL,
	"kind" text NOT NULL,
	"storage_location" text NOT NULL,
	"key" text NOT NULL,
	"size" bigint NOT NULL,
	"content_type" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_upload" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"uploader_id" text NOT NULL,
	"kind" text NOT NULL,
	"storage_location" text NOT NULL,
	"size" bigint NOT NULL,
	"content_type" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "file_from_upload_uidx" ON "file" USING btree ("upload_id");--> statement-breakpoint
CREATE UNIQUE INDEX "file_storage_key_uidx" ON "file" USING btree ("storage_location","key");--> statement-breakpoint
CREATE INDEX "file_owner_kind_state_idx" ON "file" USING btree ("owner_type","owner_id","kind","state");--> statement-breakpoint
CREATE INDEX "file_upload_owner_kind_idx" ON "file_upload" USING btree ("owner_type","owner_id","kind") WHERE "file_upload"."status" = 'uploading';--> statement-breakpoint
CREATE INDEX "file_upload_expires_at_idx" ON "file_upload" USING btree ("expires_at") WHERE "file_upload"."status" = 'uploading';