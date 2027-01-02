// The dashboard's API for listing, reading, saving, previewing and deleting articles, and for
// posting them on Facebook and X.
import type { Config, Context } from "@netlify/functions";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { articles, facebookPosts, xPosts, type Article } from "../../db/schema.js";
import { relatedStories } from "../../site/articles.js";
import { json, refuse, requireAdmin } from "../../site/auth.js";
import { clearCache } from "../../site/cache.js";
import { availableSlug, InvalidArticle, mediaKeys, readArticle, unusedKeys } from "../../site/editing.js";
import { deleteMedia } from "../../site/media.js";
import { articlePage } from "../../site/pages.js";
import { describeShare, readShare, retryShare, shareSaved } from "../../site/sharing.js";
import { describeXShare, readXShare, retryXShare, shareSavedOnX } from "../../site/x-sharing.js";

const CONFLICT = "This article was changed somewhere else since you opened it. Copy any new text you want to keep, then reload the page.";

async function removeUnusedMedia(context: Context, keys: Iterable<string>) {
  try {
    const unused = await unusedKeys(keys);
    await Promise.all(unused.map(deleteMedia));
    if (unused.length) await clearCache(context, unused.map((key) => `media-${key}`));
  } catch (error) {
    console.error("Unused photos could not be removed:", error);
  }
}

const list = async () => {
  const rows = await db
    .select({ id: articles.id, slug: articles.slug, title: articles.title, category: articles.category, author: articles.author, imageUrl: articles.imageUrl, status: articles.status, featured: articles.featured, publishedAt: articles.publishedAt, updatedAt: articles.updatedAt, facebook: facebookPosts, x: xPosts })
    .from(articles)
    .leftJoin(facebookPosts, eq(facebookPosts.articleId, articles.id))
    .leftJoin(xPosts, eq(xPosts.articleId, articles.id))
    .orderBy(desc(sql`coalesce(${articles.publishedAt}, ${articles.updatedAt})`), desc(articles.id));
  return rows.map((row) => ({ ...row, facebook: describeShare(row.facebook), x: describeXShare(row.x) }));
};

// Follows the choices in the editor. Anything but true or false leaves that post as it is. Both
// go out at the same time, and neither can fail the other or the article.
async function share(saved: Article, input: unknown) {
  const wanted = input as { facebook?: unknown; x?: unknown };
  const [facebook, x] = await Promise.all([shareSaved(saved, wanted.facebook), shareSavedOnX(saved, wanted.x)]);
  return { ...saved, facebook, x };
}

async function create(input: unknown, email: string) {
  const fields = readArticle(input);
  const [saved] = await db.insert(articles).values({ ...fields, slug: await availableSlug(fields.slug), updatedBy: email }).returning();
  return saved!;
}

async function update(before: Article, input: unknown, email: string) {
  const fields = readArticle(input);
  // A published address may already have been shared, so it stays the same until unpublished.
  const slug = before.status === "published" ? before.slug : await availableSlug(fields.slug, before.id);
  const [saved] = await db
    .update(articles)
    .set({ ...fields, slug, updatedBy: email, updatedAt: new Date(), version: before.version + 1 })
    .where(and(eq(articles.id, before.id), eq(articles.version, Number((input as { version?: unknown }).version) || 0)))
    .returning();
  return saved;
}

async function preview(input: unknown) {
  const now = new Date();
  const story: Article = { ...readArticle(input, { complete: false }), id: 0, version: 0, updatedBy: "", createdAt: now, updatedAt: now };
  return articlePage({ ...story, title: story.title || "Untitled article" }, await relatedStories(story));
}

export default async (req: Request, context: Context) => {
  const admin = await requireAdmin(req, context);
  if (admin instanceof Response) return admin;

  try {
    // /api/admin/articles, /api/admin/articles/12, or the latter with /facebook or /x
    const [, , , , param, action, ...extra] = new URL(req.url).pathname.split("/");
    if (extra.length || (action !== undefined && action !== "facebook" && action !== "x")) return refuse("That address does not exist.", 404);
    const body = async () => {
      try {
        return await req.json();
      } catch {
        throw new InvalidArticle("The article could not be read.");
      }
    };

    if (!param) {
      if (req.method === "GET") return json(await list());
      if (req.method !== "POST") return refuse("Not allowed.", 405);
      const input = await body();
      const saved = await create(input, admin.email);
      if (saved.status === "published") await clearCache(context);
      return json(await share(saved, input), 201);
    }

    if (param === "preview" && !action) {
      return req.method === "POST" ? json({ html: await preview(await body()) }) : refuse("Not allowed.", 405);
    }

    const id = /^\d{1,9}$/.test(param) ? Number(param) : 0;
    const [article] = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
    if (!article) return refuse("That article no longer exists.", 404);

    if (action) {
      if (req.method !== "POST") return refuse("Not allowed.", 405);
      const looked = ((await body()) as { looked?: unknown } | null)?.looked === true;
      const result = await (action === "x" ? retryXShare : retryShare)(article, looked);
      return "problem" in result ? refuse(result.problem, 409) : json(result);
    }

    if (req.method === "GET") {
      const [facebook, x] = await Promise.all([readShare(id), readXShare(id)]);
      return json({ ...article, facebook, x });
    }

    if (req.method === "PUT") {
      const input = await body();
      const saved = await update(article, input, admin.email);
      if (!saved) return refuse(CONFLICT, 409);
      if (article.status === "published" || saved.status === "published") await clearCache(context);
      const kept = mediaKeys(saved);
      await removeUnusedMedia(context, [...mediaKeys(article)].filter((key) => !kept.has(key)));
      return json(await share(saved, input));
    }

    if (req.method === "DELETE") {
      await db.delete(articles).where(eq(articles.id, id));
      if (article.status === "published") await clearCache(context);
      await removeUnusedMedia(context, mediaKeys(article));
      return json({ deleted: true });
    }
    return refuse("Not allowed.", 405);
  } catch (error) {
    if (error instanceof InvalidArticle) return refuse(error.message, 422);
    console.error("The dashboard request failed:", error);
    return refuse("Something went wrong on our side. Your changes were not saved, so please try again.", 500);
  }
};

export const config: Config = { path: ["/api/admin/articles", "/api/admin/articles/:id", "/api/admin/articles/:id/facebook", "/api/admin/articles/:id/x"] };
