CREATE TABLE "shared_invites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shared_id" uuid NOT NULL,
	"network" "network" NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"claimed_by" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "shared_invites_code_idx" ON "shared_invites" USING btree ("code");--> statement-breakpoint
CREATE INDEX "shared_invites_shared_idx" ON "shared_invites" USING btree ("shared_id");