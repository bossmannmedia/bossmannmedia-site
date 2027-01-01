// Posts scheduled articles on Facebook once they are live on the website. Netlify runs this on
// the published production deploy only, never on previews.
import type { Config, Context } from "@netlify/functions";
import { clearCache } from "../../site/cache.js";
import { dueArticles, shareDue } from "../../site/sharing.js";

export default async (_req: Request, context: Context) => {
  const started = Date.now();
  const due = await dueArticles();
  if (!due.length) return;
  // Facebook must find the article, not an older copy of the address from before it was live.
  await clearCache(context);
  for (const article of due) {
    // This function may run for 30 seconds. Anything left over goes out the next time.
    if (Date.now() - started > 6_000) break;
    await shareDue(article);
  }
};

export const config: Config = { schedule: "*/10 * * * *" };
