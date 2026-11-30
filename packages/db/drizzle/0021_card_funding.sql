ALTER TYPE "public"."key_kind" ADD VALUE 'card_funding';--> statement-breakpoint
ALTER TABLE "card_topups" ADD COLUMN "via" text DEFAULT 'wallet' NOT NULL;--> statement-breakpoint
ALTER TABLE "dollar_cards" ADD COLUMN "auto_below" bigint;--> statement-breakpoint
ALTER TABLE "dollar_cards" ADD COLUMN "auto_amount" bigint;