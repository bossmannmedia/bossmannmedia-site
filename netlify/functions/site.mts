// The homepage, article pages and category pages, built from the database when they are visited.
import type { Config } from "@netlify/functions";
import { homeStories, liveStories, liveStory, relatedStories } from "../../site/articles.js";
import { cachedPage } from "../../site/cache.js";
import { findCategory } from "../../site/config.js";
import { articlePage, homePage, listingPage, notFoundPage, unavailablePage } from "../../site/pages.js";

const html = (body: string, status = 200, headers: Record<string, string> = cachedPage) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Netlify-Vary": "query=page", ...headers },
  });

async function render(url: URL) {
  const [section, slug, ...extra] = url.pathname.split("/").filter(Boolean);
  if (!section) {
    const { stories, editorial } = await homeStories();
    return homePage(stories, editorial);
  }
  if (extra.length) return null;

  if (section === "news" && slug) {
    const story = await liveStory(slug);
    return story ? articlePage(story, await relatedStories(story)) : null;
  }

  const category = section === "category" ? findCategory(slug ?? "") : undefined;
  if (section === "category" && !category) return null;
  const pageNumber = Number(url.searchParams.get("page") ?? 1);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 10_000) return null;
  const { stories, hasMore } = await liveStories({ category: category?.slug, pageNumber });
  if (!stories.length && pageNumber > 1) return null;
  return listingPage({ category, stories, pageNumber, hasMore });
}

export default async (req: Request) => {
  try {
    const page = await render(new URL(req.url));
    return page ? html(page) : html(notFoundPage(), 404);
  } catch (error) {
    console.error("Could not build the page:", error);
    return html(unavailablePage(), 503, { "Cache-Control": "no-store" });
  }
};

export const config: Config = {
  path: ["/", "/news", "/news/*", "/category", "/category/*"],
  method: "GET",
};
