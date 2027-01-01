// Checks and cleans what the dashboard sends before it is stored.
import { ne, and, like, or, eq } from "drizzle-orm";
import type { Nodes } from "hast";
import { fromHtml } from "hast-util-from-html";
import { defaultSchema, sanitize, type Schema } from "hast-util-sanitize";
import { toHtml } from "hast-util-to-html";
import { db } from "../db/index.js";
import { articles, type Article } from "../db/schema.js";
import { findCategory } from "./config.js";
import { htmlToText, normalise, slugify } from "./text.js";

export class InvalidArticle extends Error {}

const MEDIA = /^\/media\/[a-z0-9-]+\.(jpg|png|webp)$/;
export const isAllowedImage = (url: string) => MEDIA.test(url) || /^https:\/\/images\.unsplash\.com\/[\w./-]+(\?[^\s"'<>]*)?$/.test(url);

// Only plain article formatting survives. Scripts, styles, embeds and unknown images are removed.
const ARTICLE_HTML: Schema = {
  tagNames: ["p", "br", "h2", "h3", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "blockquote", "hr", "img", "table", "thead", "tbody", "tr", "th", "td"],
  attributes: { a: ["href"], img: ["src", "alt"], ol: ["start"], th: ["colSpan", "rowSpan"], td: ["colSpan", "rowSpan"] },
  protocols: { href: ["http", "https", "mailto", "tel"], src: ["https"] },
  ancestors: defaultSchema.ancestors,
  strip: ["script", "style", "iframe", "object", "embed", "noscript", "template", "textarea", "title", "svg", "math"],
};

function withoutUnknownImages<T extends Nodes>(node: T): T {
  if ("children" in node) {
    node.children = node.children.filter((child) => !(child.type === "element" && child.tagName === "img" && !isAllowedImage(String(child.properties.src ?? "")))) as typeof node.children;
    node.children.forEach(withoutUnknownImages);
  }
  return node;
}

export const cleanBody = (html: string) => toHtml(withoutUnknownImages(sanitize(fromHtml(html, { fragment: true }), ARTICLE_HTML)), { characterReferences: { useNamedReferences: true } }).replace(/<p><\/p>/g, "").trim();

const LIMITS = { title: 200, summary: 400, author: 100, imageAlt: 400, imageCaption: 400, slug: 80 };

export type Fields = Pick<Article, "slug" | "title" | "summary" | "category" | "author" | "bodyHtml" | "imageUrl" | "imageAlt" | "imageCaption" | "status" | "featured" | "publishedAt" | "searchText">;

export function readArticle(input: unknown, { complete = true } = {}): Fields {
  if (!input || typeof input !== "object") throw new InvalidArticle("The article could not be read.");
  const data = input as Record<string, unknown>;
  const text = (key: keyof typeof LIMITS, label: string) => {
    const value = typeof data[key] === "string" ? (data[key] as string).replace(/\s+/g, " ").trim() : "";
    if (value.length > LIMITS[key]) throw new InvalidArticle(`${label} is too long. Keep it under ${LIMITS[key]} characters.`);
    return value;
  };

  const title = text("title", "The headline");
  const summary = text("summary", "The summary");
  const author = text("author", "The author");
  const imageAlt = text("imageAlt", "The photo description");
  const imageCaption = text("imageCaption", "The caption");
  const category = typeof data.category === "string" ? data.category : "";
  const imageUrl = typeof data.imageUrl === "string" ? data.imageUrl : "";
  const status = data.status === "published" ? "published" : "draft";
  const rawBody = typeof data.bodyHtml === "string" ? data.bodyHtml : "";
  if (rawBody.length > 500_000) throw new InvalidArticle("The article text is too long.");
  const bodyHtml = cleanBody(rawBody);
  const bodyText = htmlToText(bodyHtml);

  if (category && !findCategory(category)) throw new InvalidArticle("Choose a category from the list.");
  if (imageUrl && !isAllowedImage(imageUrl)) throw new InvalidArticle("Upload the featured image again.");

  let publishedAt: Date | null = null;
  if (typeof data.publishedAt === "string" && data.publishedAt) {
    publishedAt = new Date(data.publishedAt);
    const year = publishedAt.getUTCFullYear();
    if (Number.isNaN(year) || year < 1990 || year > 2100) throw new InvalidArticle("Check the publication date.");
  }

  if (complete && !title) throw new InvalidArticle("Add a headline before saving.");
  if (complete && status === "published") {
    const missing = [
      [summary, "a summary"],
      [category, "a category"],
      [author, "an author"],
      [bodyText, "the article text"],
      [imageUrl, "a featured image"],
      [imageAlt, "a photo description"],
    ].flatMap(([value, label]) => (value ? [] : [label!]));
    if (missing.length) throw new InvalidArticle(`Before publishing, add ${new Intl.ListFormat("en-GB").format(missing)}.`);
    publishedAt ??= new Date();
  }

  return {
    slug: slugify(text("slug", "The web address") || title),
    title, summary, category, author, bodyHtml, imageUrl, imageAlt, imageCaption, status, publishedAt,
    featured: data.featured === true,
    searchText: normalise([title, findCategory(category)?.name, author, summary, bodyText].join(" ")),
  };
}

// Two stories can share a headline but not an address, so the later one gets -2, -3 and so on.
export async function availableSlug(wanted: string, ownId = 0) {
  const base = wanted || "story";
  const rows = await db.select({ slug: articles.slug }).from(articles).where(and(ne(articles.id, ownId), or(eq(articles.slug, base), like(articles.slug, `${base}-%`))));
  const taken = new Set(rows.map((row) => row.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export const mediaKeys = (article: Pick<Article, "imageUrl" | "bodyHtml">) =>
  new Set([...`${article.imageUrl} ${article.bodyHtml}`.matchAll(/\/media\/([a-z0-9-]+\.(?:jpg|png|webp))/g)].map((match) => match[1]!));

export async function unusedKeys(keys: Iterable<string>) {
  const unused: string[] = [];
  for (const key of keys) {
    const [user] = await db.select({ id: articles.id }).from(articles).where(or(like(articles.imageUrl, `%${key}%`), like(articles.bodyHtml, `%${key}%`))).limit(1);
    if (!user) unused.push(key);
  }
  return unused;
}
