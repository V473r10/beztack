CREATE TABLE "file_attachment" (
	"id" text PRIMARY KEY NOT NULL,
	"file_id" text NOT NULL,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"slot" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "file" ADD COLUMN "trashed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "file" ADD COLUMN "trashed_by" text;--> statement-breakpoint
ALTER TABLE "file_attachment" ADD CONSTRAINT "file_attachment_file_id_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."file"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "file_attachment_live_uidx" ON "file_attachment" USING btree ("file_id","record_type","record_id","slot") WHERE "file_attachment"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "file_attachment_record_idx" ON "file_attachment" USING btree ("record_type","record_id") WHERE "file_attachment"."removed_at" is null;