CREATE TABLE "file_storage_alarm" (
	"id" text PRIMARY KEY NOT NULL,
	"raised_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
