import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const articles = pgTable(
  "articles",
  {
    id: serial().primaryKey(),
    slug: text().notNull().unique(),
    title: text().notNull(),
    summary: text().notNull().default(""),
    category: text().notNull().default(""),
    author: text().notNull().default(""),
    bodyHtml: text("body_html").notNull().default(""),
    imageUrl: text("image_url").notNull().default(""),
    imageAlt: text("image_alt").notNull().default(""),
    imageCaption: text("image_caption").notNull().default(""),
    status: text({ enum: ["draft", "published"] }).notNull().default("draft"),
    featured: boolean().notNull().default(false),
    // A published article stays hidden until this moment, which is how scheduling works.
    publishedAt: timestamp("published_at", { withTimezone: true }),
    // Lower-case text without accents, rebuilt on every save and used by the site search.
    searchText: text("search_text").notNull().default(""),
    // Goes up by one on every save, so an old browser tab cannot overwrite newer work.
    version: integer().notNull().default(1),
    updatedBy: text("updated_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("articles_status_published_at_idx").on(table.status, table.publishedAt),
    index("articles_category_idx").on(table.category),
    check("articles_status_check", sql`${table.status} in ('draft', 'published')`),
    check("articles_published_has_date", sql`${table.status} = 'draft' or ${table.publishedAt} is not null`),
  ],
);

export type Article = typeof articles.$inferSelect;

// The Facebook post of each article, kept apart so saving an article never touches it. There is
// at most one row per article, and site/sharing.ts claims it before sending anything, which is
// what stops an article from being posted twice.
export const facebookPosts = pgTable(
  "facebook_posts",
  {
    articleId: integer("article_id").primaryKey().references(() => articles.id, { onDelete: "cascade" }),
    status: text({ enum: ["waiting", "sending", "published", "failed"] }).notNull(),
    // Facebook's own number for the post. Only set once Facebook has confirmed it.
    postId: text("post_id"),
    error: text().notNull().default(""),
    // The link of a post that was sent without a clear answer, so it may be on the Page.
    unconfirmedLink: text("unconfirmed_link"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("facebook_posts_status_idx").on(table.status),
    check("facebook_posts_status_check", sql`${table.status} in ('waiting', 'sending', 'published', 'failed')`),
    check("facebook_posts_published_has_id", sql`${table.status} <> 'published' or ${table.postId} is not null`),
  ],
);

export type FacebookPost = typeof facebookPosts.$inferSelect;

// The connected X account and the switch for automatic posting. There is only ever one row.
// X replaces both tokens every two hours, so they cannot be environment variables. They are
// encrypted with a key made from X_CLIENT_SECRET, which is not in the database.
export const xAccount = pgTable(
  "x_account",
  {
    id: integer().primaryKey().default(1),
    autoPublish: boolean("auto_publish").notNull().default(true),
    userId: text("user_id"),
    username: text(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    // Why the account has to be connected again. Empty while the connection works.
    problem: text().notNull().default(""),
  },
  (table) => [check("x_account_single_row", sql`${table.id} = 1`)],
);

// The X post of each article, with the same rules as facebook_posts. "off" remembers that an
// editor chose not to post the article, and "waiting" on a draft that it goes out once live.
export const xPosts = pgTable(
  "x_posts",
  {
    articleId: integer("article_id").primaryKey().references(() => articles.id, { onDelete: "cascade" }),
    status: text({ enum: ["off", "waiting", "sending", "published", "failed"] }).notNull(),
    // X's own number for the post. Only set once X has confirmed it.
    postId: text("post_id"),
    error: text().notNull().default(""),
    // The link of a post that was sent without a clear answer, so it may be on X.
    unconfirmedLink: text("unconfirmed_link"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("x_posts_status_idx").on(table.status),
    check("x_posts_status_check", sql`${table.status} in ('off', 'waiting', 'sending', 'published', 'failed')`),
    check("x_posts_published_has_id", sql`${table.status} <> 'published' or ${table.postId} is not null`),
  ],
);

export type XPost = typeof xPosts.$inferSelect;

// Who is logged in to the newsroom. Only a hash of each session's cookie is kept, so a copy
// of this table cannot be used to log in. Passwords are never stored here: Netlify Identity
// keeps them, hashed with bcrypt.
export const adminSessions = pgTable(
  "admin_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    email: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // When the account was last confirmed with Identity to exist and still be an administrator.
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("admin_sessions_user_id_idx").on(table.userId)],
);

// Recent attempts to log in, reset a password or use the setup code. They slow down guessing.
// Network and email addresses are stored as hashes and removed after a day.
export const authAttempts = pgTable(
  "auth_attempts",
  {
    id: serial().primaryKey(),
    action: text().notNull(),
    subject: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("auth_attempts_lookup_idx").on(table.action, table.subject, table.createdAt)],
);
