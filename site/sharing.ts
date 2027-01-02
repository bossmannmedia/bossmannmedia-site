// Decides when an article goes to the Facebook Page, and remembers what happened. The rules:
// - Only a published article whose publication time has arrived is posted.
// - An article's row is claimed in the database before anything is sent, so two requests can
//   never post it at the same time, and a posted article is never posted again.
// - When Facebook gives no clear answer, the next try first looks for the post on the Page.
// - Nothing here can undo or block the publication on the website.
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { articles, facebookPosts, type Article, type FacebookPost } from "../db/schema.js";
import { createPost, findPost, isProduction, NotConnected, pageToken, refreshLink, Refused } from "./facebook.js";
import { storyUrl } from "./pages.js";
import { absolute } from "./text.js";

// What the dashboard gets to know about an article's Facebook post.
export interface Share {
  state: "waiting" | "sending" | "published" | "failed";
  at: string | null;
  postUrl: string;
  detail: string;
}

const MINUTE = 60_000;
// Longer than a function can run, so a claim this old belongs to one that was cut off.
const CUT_OFF = 2 * MINUTE;
const UNCLEAR = "Facebook did not confirm the post, so it may or may not be on the Page. Wait a minute and try again. The Page is checked first, so the article is not posted twice.";

export function describeShare(row: FacebookPost | null | undefined): Share | null {
  if (!row) return null;
  const share: Share = { state: row.status, at: row.sentAt?.toISOString() ?? null, postUrl: row.postId ? `https://www.facebook.com/${row.postId}` : "", detail: row.status === "failed" ? row.error : "" };
  if (row.status === "sending" && Date.now() - (row.claimedAt?.getTime() ?? 0) > CUT_OFF) return { ...share, state: "failed", detail: row.unconfirmedLink ? UNCLEAR : "Publishing was interrupted before anything was sent. Please try again." };
  return share;
}

const mine = (id: number) => eq(facebookPosts.articleId, id);
const readRow = async (id: number) => (await db.select().from(facebookPosts).where(mine(id)).limit(1))[0];
export const readShare = async (id: number) => describeShare(await readRow(id));

// ---------- the post ----------
const isLive = (article: Article) => article.status === "published" && article.publishedAt!.getTime() <= Date.now();

// Facebook adds a card with the article's photo and headline from the link itself.
export function postText(article: Pick<Article, "title" | "summary" | "category">, link: string) {
  const invitation = article.category === "opinion" ? "Read the full opinion on BossmannMedia:" : "Read the full story on BossmannMedia:";
  return [article.title, article.summary, `${invitation}\n${link}`].filter(Boolean).join("\n\n");
}

// Codes are from Meta's list: 1 and 2 are faults on Facebook's side, and 506 means that the same
// post was just made. In these cases, the post may exist.
const isClearRefusal = (error: unknown): error is Refused => error instanceof Refused && ![1, 2, 506].includes(error.code);

function explain(error: unknown) {
  if (error instanceof NotConnected) return `${error.message} Open Facebook in the menu to fix the connection, then try again.`;
  if (!(error instanceof Refused)) return "Facebook could not be reached. Please try again in a few minutes.";
  const { code, message } = error;
  if (code === 190 || code === 102) return "Facebook no longer accepts the connection to the Page. Open Facebook in the menu, connect the Page again, then try again.";
  if (code === 10 || (code >= 200 && code <= 299)) return `Facebook says the connection may not do this. Open Facebook in the menu to check its permissions. Facebook's answer: ${message}`;
  if ([4, 17, 32, 341, 613].includes(code)) return "Facebook is limiting how many requests the Page can send. Please try again later.";
  if (code === 368) return `Facebook has temporarily blocked the Page from posting. Facebook's answer: ${message}`;
  return `Facebook refused the post: ${message}`;
}

// ---------- sending ----------
// Takes the row for this request only. Returns nothing when another request has it, when the
// article is already on Facebook, or when an unclear attempt is less than a minute old.
async function claim(id: number) {
  const [row] = await db
    .update(facebookPosts)
    .set({ status: "sending", claimedAt: new Date() })
    .where(
      and(
        mine(id),
        or(inArray(facebookPosts.status, ["waiting", "failed"]), and(eq(facebookPosts.status, "sending"), lt(facebookPosts.claimedAt, new Date(Date.now() - CUT_OFF)))),
        or(isNull(facebookPosts.unconfirmedLink), lt(facebookPosts.sentAt, new Date(Date.now() - MINUTE))),
      ),
    )
    .returning();
  return row;
}

const note = (id: number, values: Partial<FacebookPost>) => db.update(facebookPosts).set(values).where(and(mine(id), eq(facebookPosts.status, "sending")));
const published = (id: number, postId: string, sentAt?: Date) => note(id, { status: "published", postId, error: "", unconfirmedLink: null, ...(sentAt && { sentAt }) });
const failed = (id: number, error: string, more: Partial<FacebookPost> = {}) => note(id, { status: "failed", error, ...more });
const log = (what: string, id: number, error: unknown) => console.error(`${what} (article ${id}):`, error instanceof Refused ? `code ${error.code}, ${error.message}` : error instanceof Error ? error.message : "unknown error");

type Outcome = "done" | "not-claimed" | "cannot-look";

// `looked` means that an editor has checked the Page and the unconfirmed post is not there.
async function send(article: Article, looked = false): Promise<Outcome> {
  const { id } = article;
  const row = await claim(id);
  if (!row) return "not-claimed";
  if (!isProduction()) {
    await failed(id, "This is a preview of the website, so nothing was sent to Facebook. Articles are posted from bossmannmedia.org only.");
    return "done";
  }

  let token: string;
  try {
    token = await pageToken();
  } catch (error) {
    log("The Facebook connection could not be used", id, error);
    await failed(id, explain(error));
    return "done";
  }

  if (row.unconfirmedLink && !looked) {
    try {
      const existing = await findPost(token, row.unconfirmedLink, new Date(row.sentAt!.getTime() - 5 * MINUTE));
      if (existing) {
        await published(id, existing);
        return "done";
      }
    } catch (error) {
      log("The Page could not be searched for an earlier post", id, error);
      await failed(id, `An earlier try may have reached the Page, and that could not be checked, so nothing was sent this time. ${explain(error)}`);
      return "cannot-look";
    }
  }

  const link = absolute(storyUrl(article));
  // A post without a fresh photo is better than no post, so a failure here does not stop it.
  await refreshLink(token, link).catch((error) => log("Facebook could not refresh the article's link", id, error));

  // Written down first: if this function is cut off while waiting, the next try knows.
  const sentAt = new Date();
  await note(id, { unconfirmedLink: link, sentAt });
  let postId: string;
  try {
    postId = await createPost(token, postText(article, link), link);
  } catch (error) {
    log("The article was not confirmed on Facebook", id, error);
    if (isClearRefusal(error)) await failed(id, explain(error), { unconfirmedLink: null, sentAt: null });
    else await failed(id, UNCLEAR);
    return "done";
  }
  await published(id, postId, sentAt);
  return "done";
}

// ---------- what the dashboard and the timer use ----------
async function queue(id: number) {
  await db.insert(facebookPosts).values({ articleId: id, status: "waiting" }).onConflictDoUpdate({ target: facebookPosts.articleId, set: { status: "waiting" }, setWhere: eq(facebookPosts.status, "failed") });
}

async function unqueue(id: number) {
  const waiting = and(mine(id), eq(facebookPosts.status, "waiting"));
  await db.update(facebookPosts).set({ status: "failed", error: UNCLEAR }).where(and(waiting, isNotNull(facebookPosts.unconfirmedLink)));
  await db.delete(facebookPosts).where(waiting);
}

// Runs after an article was saved. `wanted` is the Facebook box in the editor. Whatever goes
// wrong here is reported as a Facebook problem, because the article itself is already saved.
export async function shareSaved(article: Article, wanted: unknown): Promise<Share | null> {
  try {
    if (article.status === "draft" || wanted === false) await unqueue(article.id);
    else if (wanted === true) {
      await queue(article.id);
      if (isLive(article)) await send(article);
    }
    return await readShare(article.id);
  } catch (error) {
    log("The Facebook post could not be handled", article.id, error);
    return wanted === true && article.status === "published" ? { state: "failed", at: null, postUrl: "", detail: "The article was saved, but something went wrong with its Facebook post. Reload the page in a few minutes to see its status." } : null;
  }
}

export async function retryShare(article: Article, looked: boolean): Promise<{ facebook: Share | null; cannotLook: boolean } | { problem: string }> {
  if (!isLive(article)) return { problem: "Publish the article on the website first." };
  const outcome = await send(article, looked);
  const facebook = await readShare(article.id);
  if (outcome === "not-claimed" && facebook?.state !== "published") {
    return { problem: !facebook ? "Choose “Also publish to Facebook” and save the article first." : facebook.state === "failed" ? "Facebook may still be working on the last try. Please wait a minute, then try again." : "This article is already on its way to Facebook." };
  }
  return { facebook, cannotLook: outcome === "cannot-look" };
}

// Articles that were scheduled, or whose request was cut off before anything was sent.
export const dueArticles = async () =>
  (
    await db
      .select({ article: articles })
      .from(facebookPosts)
      .innerJoin(articles, eq(articles.id, facebookPosts.articleId))
      .where(and(eq(facebookPosts.status, "waiting"), eq(articles.status, "published"), lte(articles.publishedAt, sql`now()`)))
      .orderBy(asc(articles.publishedAt))
      .limit(5)
  ).map((row) => row.article);

export const shareDue = (article: Article) => send(article);
