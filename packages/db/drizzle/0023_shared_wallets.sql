CREATE TABLE "shared_approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"proposal_id" uuid NOT NULL,
	"member" text NOT NULL,
	"signer" text NOT NULL,
	"decision" text NOT NULL,
	"signature" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_members" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shared_id" uuid NOT NULL,
	"network" "network" NOT NULL,
	"member" text NOT NULL,
	"name" text NOT NULL,
	"signer" text,
	"status" text DEFAULT 'invited' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"network" "network" NOT NULL,
	"account" text NOT NULL,
	"created_by" text NOT NULL,
	"recipient" text NOT NULL,
	"amount" bigint NOT NULL,
	"note" text,
	"request" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"tx_hash" text,
	"problem" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_wallets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"network" "network" NOT NULL,
	"name" text NOT NULL,
	"threshold" integer NOT NULL,
	"salt" text NOT NULL,
	"created_by" text NOT NULL,
	"address" text,
	"status" text DEFAULT 'inviting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "shared_approvals_member_idx" ON "shared_approvals" USING btree ("proposal_id","member");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_members_member_idx" ON "shared_members" USING btree ("shared_id","member");--> statement-breakpoint
CREATE INDEX "shared_members_wallet_idx" ON "shared_members" USING btree ("member","network");--> statement-breakpoint
CREATE INDEX "shared_proposals_account_idx" ON "shared_proposals" USING btree ("account","network","created_at");--> statement-breakpoint
CREATE INDEX "shared_wallets_address_idx" ON "shared_wallets" USING btree ("address","network");