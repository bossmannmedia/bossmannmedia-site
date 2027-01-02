CREATE TABLE "facebook_posts" (
	"article_id" integer PRIMARY KEY,
	"status" text NOT NULL,
	"post_id" text,
	"error" text DEFAULT '' NOT NULL,
	"unconfirmed_link" text,
	"sent_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "facebook_posts_status_check" CHECK ("status" in ('waiting', 'sending', 'published', 'failed')),
	CONSTRAINT "facebook_posts_published_has_id" CHECK ("status" <> 'published' or "post_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "facebook_posts_status_idx" ON "facebook_posts" ("status");--> statement-breakpoint
ALTER TABLE "facebook_posts" ADD CONSTRAINT "facebook_posts_article_id_articles_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE;