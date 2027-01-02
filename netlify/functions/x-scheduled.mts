// Posts scheduled articles on X once they are live on the website. Netlify runs this on the
// published production deploy only, never on previews. It runs between the Facebook rounds.
import type { Config, Context } from "@netlify/functions";
import { clearCache } from "../../site/cache.js";
import { dueOnX, shareDueOnX } from "../../site/x-sharing.js";

export default async (_req: Request, context: Context) => {
  const started = Date.now();
  const due = await dueOnX();
  if (!due.length) return;
  // X must find the article, not an older copy of the address from before it was live.
  await clearCache(context);
  for (const article of due) {
    // This function may run for 30 seconds. Anything left over goes out the next time.
    if (Date.now() - started > 6_000) break;
    await shareDueOnX(article);
  }
};

export const config: Config = { schedule: "5-55/10 * * * *" };
