CREATE TABLE "x_account" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"auto_publish" boolean DEFAULT true NOT NULL,
	"user_id" text,
	"username" text,
	"access_token" text,
	"refresh_token" text,
	"access_expires_at" timestamp with time zone,
	"connected_at" timestamp with time zone,
	"problem" text DEFAULT '' NOT NULL,
	CONSTRAINT "x_account_single_row" CHECK ("id" = 1)
);
--> statement-breakpoint
CREATE TABLE "x_posts" (
	"article_id" integer PRIMARY KEY,
	"status" text NOT NULL,
	"post_id" text,
	"error" text DEFAULT '' NOT NULL,
	"unconfirmed_link" text,
	"sent_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "x_posts_status_check" CHECK ("status" in ('off', 'waiting', 'sending', 'published', 'failed')),
	CONSTRAINT "x_posts_published_has_id" CHECK ("status" <> 'published' or "post_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "x_posts_status_idx" ON "x_posts" ("status");--> statement-breakpoint
ALTER TABLE "x_posts" ADD CONSTRAINT "x_posts_article_id_articles_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE;