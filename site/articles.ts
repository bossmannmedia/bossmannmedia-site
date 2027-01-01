// Everything that reads or writes articles.
import { and, desc, eq, like, lte, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { articles, type Article } from "../db/schema.js";
import { PAGE_SIZE } from "./config.js";
import { normalise } from "./text.js";

// Readers only ever see published articles whose publication time has arrived.
const live = () => and(eq(articles.status, "published"), lte(articles.publishedAt, sql`now()`));
const newestFirst = [desc(articles.publishedAt), desc(articles.id)];

export async function homeStories() {
  const [stories, [editorial]] = await Promise.all([
    db.select().from(articles).where(live()).orderBy(desc(articles.featured), ...newestFirst).limit(7),
    db.select().from(articles).where(and(live(), eq(articles.category, "opinion"))).orderBy(...newestFirst).limit(1),
  ]);
  return { stories, editorial };
}

export async function liveStories({ category, pageNumber = 1 }: { category?: string; pageNumber?: number }) {
  const rows = await db
    .select()
    .from(articles)
    .where(and(live(), category ? eq(articles.category, category) : undefined))
    .orderBy(...newestFirst)
    .limit(PAGE_SIZE + 1)
    .offset((pageNumber - 1) * PAGE_SIZE);
  return { stories: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function liveStory(slug: string): Promise<Article | undefined> {
  const [story] = await db.select().from(articles).where(and(live(), eq(articles.slug, slug))).limit(1);
  return story;
}

export const relatedStories = (story: Pick<Article, "id" | "category">) =>
  db
    .select()
    .from(articles)
    .where(and(live(), ne(articles.id, story.id)))
    .orderBy(desc(sql`${articles.category} = ${story.category}`), ...newestFirst)
    .limit(3);

// Every word must appear somewhere in the story. Headline matches rank highest, and repeated
// mentions (up to ten) lift stories that are really about the word.
export async function searchStories(query: string) {
  const words = normalise(query).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const rows = await db
    .select()
    .from(articles)
    .where(and(live(), ...words.map((word) => like(articles.searchText, `%${word.replace(/[\\%_]/g, "\\$&")}%`))))
    .orderBy(...newestFirst)
    .limit(100);
  const score = (story: Article) => {
    const title = normalise(story.title);
    const summary = normalise(story.summary);
    const author = normalise(story.author);
    return words.reduce(
      (sum, word) =>
        sum + (title.includes(word) ? 8 : 0) + (story.category.includes(word) ? 5 : 0) + (author.includes(word) ? 4 : 0) + (summary.includes(word) ? 3 : 0) + Math.min(story.searchText.split(word).length - 1, 10) / 5,
      0,
    );
  };
  return rows
    .map((story) => ({ story, score: score(story) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map((match) => match.story);
}
