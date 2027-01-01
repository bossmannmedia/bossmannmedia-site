import type { Config } from "@netlify/functions";
import { searchStories } from "../../site/articles.js";
import { cachedPage } from "../../site/cache.js";
import { findCategory } from "../../site/config.js";
import { storyUrl } from "../../site/pages.js";
import { formatDate, image } from "../../site/text.js";

export default async (req: Request) => {
  const query = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 200);
  const stories = await searchStories(query);
  const results = stories.map((story) => ({
    title: story.title,
    summary: story.summary,
    tag: findCategory(story.category)?.tag ?? "News",
    author: story.author,
    date: formatDate(story.publishedAt!),
    url: storyUrl(story),
    image: story.imageUrl && image(story.imageUrl, 400),
  }));
  return Response.json(results, { headers: { ...cachedPage, "Netlify-Vary": "query=q" } });
};

export const config: Config = { path: "/api/search", method: "GET", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };
