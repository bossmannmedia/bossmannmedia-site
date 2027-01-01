import type { Context } from "@netlify/functions";
import { purgeCache } from "@netlify/cache";

// Pages are kept on Netlify's CDN and cleared whenever an article changes. The one-minute
// limit is what lets a scheduled article appear without anyone saving anything.
export const cachedPage = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "Netlify-CDN-Cache-Control": "public, durable, max-age=60, stale-while-revalidate=60",
  "Netlify-Cache-Tag": "articles",
};

export async function clearCache(context: Context, tags = ["articles"]) {
  if (Netlify.env.get("NETLIFY_DEV")) return;
  try {
    await purgeCache({ tags });
  } catch (error) {
    // Two saves within a few seconds can hit Netlify's purge limit, so try once more shortly.
    console.warn("Cache purge failed, retrying:", error);
    context.waitUntil(new Promise((resolve) => setTimeout(resolve, 6000)).then(() => purgeCache({ tags })).catch((again) => console.error("Cache purge failed again:", again)));
  }
}
