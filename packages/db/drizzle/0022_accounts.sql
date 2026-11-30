CREATE TABLE "pending_passkeys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"network" "network" NOT NULL,
	"account" text NOT NULL,
	"signer" text NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"network" "network" NOT NULL,
	"address" text NOT NULL,
	"kind" text DEFAULT 'personal' NOT NULL,
	"name" text,
	"salt" text NOT NULL,
	"version" bigint NOT NULL,
	"threshold" integer NOT NULL,
	"tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_signers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"network" "network" NOT NULL,
	"account" text NOT NULL,
	"signer" text NOT NULL,
	"weight" integer DEFAULT 1 NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"member" text,
	"credential_id" text,
	"public_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pending_passkeys_credential_idx" ON "pending_passkeys" USING btree ("credential_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_accounts_address_idx" ON "wallet_accounts" USING btree ("address","network");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_signers_account_signer_idx" ON "wallet_signers" USING btree ("account","signer","network");--> statement-breakpoint
CREATE INDEX "wallet_signers_signer_idx" ON "wallet_signers" USING btree ("signer","network");--> statement-breakpoint
CREATE INDEX "wallet_signers_credential_idx" ON "wallet_signers" USING btree ("credential_id");