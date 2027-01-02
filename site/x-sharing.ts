// Decides when an article goes to X, and remembers what happened. It works separately from
// site/sharing.ts, which does the same for Facebook, so neither can hold up the other. The rules:
// - Only a published article whose publication time has arrived is posted.
// - An article's row is claimed in the database before anything is sent, so two requests can
//   never post it at the same time, and a posted article is never posted again.
// - When X gives no clear answer, the next try first looks for the post on the account.
// - Nothing here can undo or block the publication on the website.
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { articles, xPosts, type Article, type XPost } from "../db/schema.js";
import { isProduction } from "./facebook.js";
import { imageType } from "./media.js";
import { storyUrl } from "./pages.js";
import { absolute, image } from "./text.js";
import { xText } from "./x-text.js";
import { createXPost, findXPost, markBroken, uploadXPhoto, xAccess, XNotConnected, XRefused } from "./x.js";

// What the dashboard gets to know about an article's X post. "off" means that an editor chose
// not to post it, and "waiting" on a draft that it is posted once the article is live.
export interface XShare {
  state: "off" | "waiting" | "sending" | "published" | "failed";
  at: string | null;
  postUrl: string;
  detail: string;
}

const MINUTE = 60_000;
// Longer than a function can run, so a claim this old belongs to one that was cut off.
const CUT_OFF = 2 * MINUTE;
const MAX_PHOTO = 5 * 1024 * 1024;
const UNCLEAR = "X did not confirm the post, so it may or may not be there. Wait a minute and try again. The account is checked first, so the article is not posted twice.";

export function describeXShare(row: XPost | null | undefined): XShare | null {
  if (!row) return null;
  const share: XShare = { state: row.status, at: row.sentAt?.toISOString() ?? null, postUrl: row.postId ? `https://x.com/i/web/status/${row.postId}` : "", detail: row.status === "failed" ? row.error : "" };
  if (row.status === "sending" && Date.now() - (row.claimedAt?.getTime() ?? 0) > CUT_OFF) return { ...share, state: "failed", detail: row.unconfirmedLink ? UNCLEAR : "Publishing was interrupted before anything was sent. Please try again." };
  return share;
}

const mine = (id: number) => eq(xPosts.articleId, id);
export const readXShare = async (id: number) => describeXShare((await db.select().from(xPosts).where(mine(id)).limit(1))[0]);
const isLive = (article: Article) => article.status === "published" && article.publishedAt!.getTime() <= Date.now();

function explain(error: unknown) {
  if (error instanceof XNotConnected) return `${error.message} Open X in the menu to fix the connection, then try again.`;
  if (!(error instanceof XRefused)) return "X could not be reached. Please try again in a few minutes.";
  const { status, type, message } = error;
  if (status === 401) return "X no longer accepts the connection. Open X in the menu, connect the account again, then try again.";
  if (status === 402 || type === "credits-depleted") return "The X developer account has no credits left. Add credits at console.x.com, then try again.";
  if (type === "spend-cap-reached" || type === "usage-capped") return "The X developer account has reached its spending or usage limit. Raise it at console.x.com, then try again.";
  if (status === 429) return "X is limiting how many requests the website can send. Please try again later.";
  return `X refused the post: ${message}`;
}

// ---------- sending ----------
// Takes the row for this request only. Returns nothing when another request has it, when the
// article is already on X or switched off, or when an unclear attempt is less than a minute old.
async function claim(id: number) {
  const [row] = await db
    .update(xPosts)
    .set({ status: "sending", claimedAt: new Date() })
    .where(
      and(
        mine(id),
        or(inArray(xPosts.status, ["waiting", "failed"]), and(eq(xPosts.status, "sending"), lt(xPosts.claimedAt, new Date(Date.now() - CUT_OFF)))),
        or(isNull(xPosts.unconfirmedLink), lt(xPosts.sentAt, new Date(Date.now() - MINUTE))),
      ),
    )
    .returning();
  return row;
}

const note = (id: number, values: Partial<XPost>) => db.update(xPosts).set(values).where(and(mine(id), eq(xPosts.status, "sending")));
const published = (id: number, postId: string) => note(id, { status: "published", postId, error: "", unconfirmedLink: null });
const failed = (id: number, error: string, more: Partial<XPost> = {}) => note(id, { status: "failed", error, ...more });
const log = (what: string, id: number, error: unknown) => console.error(`${what} (article ${id}):`, error instanceof XRefused ? `${error.status} ${error.type}, ${error.message}` : error instanceof Error ? error.message : "unknown error");

// The featured image, ready to attach. Without it the post still goes out, and X shows the
// photo in a card made from the article page instead.
async function photoFor(article: Article, token: string) {
  // Covers all steps together, so a slow photo cannot use up the time needed for the post.
  const signal = AbortSignal.timeout(12_000);
  try {
    const response = await fetch(absolute(image(article.imageUrl, 1600)), { headers: { Accept: "image/jpeg,image/png" }, signal });
    const data = await response.arrayBuffer();
    const type = imageType(data);
    if (!response.ok || !type || data.byteLength > MAX_PHOTO) throw new Error(`The featured image could not be used (${response.status}, ${data.byteLength} bytes).`);
    return await uploadXPhoto(token, new Blob([data], { type: `image/${type === "jpg" ? "jpeg" : type}` }), article.imageAlt, signal);
  } catch (error) {
    log("The post goes out without an attached photo", article.id, error);
    return null;
  }
}

type Outcome = "done" | "not-claimed" | "cannot-look";

// `looked` means that an editor has checked the account and the unconfirmed post is not there.
async function send(article: Article, looked = false): Promise<Outcome> {
  const { id } = article;
  const row = await claim(id);
  if (!row) return "not-claimed";
  if (!isProduction()) {
    await failed(id, "This is a preview of the website, so nothing was sent to X. Articles are posted from bossmannmedia.org only.");
    return "done";
  }

  let access: Awaited<ReturnType<typeof xAccess>>;
  try {
    access = await xAccess();
  } catch (error) {
    log("The X connection could not be used", id, error);
    await failed(id, explain(error));
    return "done";
  }

  if (row.unconfirmedLink && !looked) {
    try {
      const existing = await findXPost(access, row.unconfirmedLink, new Date(row.sentAt!.getTime() - 5 * MINUTE));
      if (existing) {
        await published(id, existing);
        return "done";
      }
    } catch (error) {
      log("The X account could not be searched for an earlier post", id, error);
      await failed(id, `An earlier try may have reached X, and that could not be checked, so nothing was sent this time. ${explain(error)}`);
      return "cannot-look";
    }
  }

  const link = absolute(storyUrl(article));
  const text = xText(article, link);
  const photo = article.imageUrl ? await photoFor(article, access.token) : null;

  // Written down first: if this function is cut off while waiting, the next try knows.
  await note(id, { unconfirmedLink: link, sentAt: new Date() });
  try {
    let postId: string;
    try {
      postId = await createXPost(access.token, text, photo);
    } catch (error) {
      // A plain 400 means that X did not accept what was sent. The photo is the likely cause.
      if (!photo || !(error instanceof XRefused) || error.status !== 400) throw error;
      log("X refused the post with its photo, so it is sent without", id, error);
      postId = await createXPost(access.token, text, null);
    }
    await published(id, postId);
  } catch (error) {
    log("The article was not confirmed on X", id, error);
    // X refuses the same text twice, which means that this article is already there.
    if (error instanceof XRefused && error.status === 403 && /duplicate/i.test(error.message)) {
      const existing = await findXPost(access, link, new Date(row.createdAt.getTime() - 5 * MINUTE)).catch(() => null);
      if (existing) {
        await published(id, existing);
        return "done";
      }
    }
    if (!(error instanceof XRefused)) await failed(id, UNCLEAR);
    else {
      if (error.status === 401) await markBroken();
      await failed(id, explain(error), { unconfirmedLink: null, sentAt: null });
    }
  }
  return "done";
}

// ---------- what the dashboard and the timer use ----------
// Keeps the editor's choice. A post that is on X, or on its way, is never changed. A failed one
// of a live article keeps its status too, because the editor offers a button for it instead.
async function choose({ id, status }: Article, wanted: boolean) {
  const from: XPost["status"][] = wanted ? ["off", "failed"] : status === "draft" ? ["waiting", "failed"] : ["waiting"];
  const to = wanted ? "waiting" : "off";
  await db.insert(xPosts).values({ articleId: id, status: to }).onConflictDoUpdate({ target: xPosts.articleId, set: { status: to }, setWhere: inArray(xPosts.status, from) });
}

// Runs after an article was saved. `wanted` is the X box in the editor, and anything but true or
// false leaves the post as it is. Whatever goes wrong here is reported as a problem with X,
// because the article itself is already saved.
export async function shareSavedOnX(article: Article, wanted: unknown): Promise<XShare | null> {
  try {
    if (typeof wanted === "boolean") await choose(article, wanted);
    if (wanted === true && isLive(article)) await send(article);
    return await readXShare(article.id);
  } catch (error) {
    log("The X post could not be handled", article.id, error);
    return wanted === true && article.status === "published" ? { state: "failed", at: null, postUrl: "", detail: "The article was saved, but something went wrong with its X post. Reload the page in a few minutes to see its status." } : null;
  }
}

export async function retryXShare(article: Article, looked: boolean): Promise<{ x: XShare | null; cannotLook: boolean } | { problem: string }> {
  if (!isLive(article)) return { problem: "Publish the article on the website first." };
  const outcome = await send(article, looked);
  const x = await readXShare(article.id);
  if (outcome === "not-claimed" && x?.state !== "published") {
    return { problem: !x || x.state === "off" ? "Choose “Also publish to X” and save the article first." : x.state === "failed" ? "X may still be working on the last try. Please wait a minute, then try again." : "This article is already on its way to X." };
  }
  return { x, cannotLook: outcome === "cannot-look" };
}

// Articles that were scheduled, or whose request was cut off before anything was sent.
export const dueOnX = async () =>
  (
    await db
      .select({ article: articles })
      .from(xPosts)
      .innerJoin(articles, eq(articles.id, xPosts.articleId))
      .where(and(eq(xPosts.status, "waiting"), eq(articles.status, "published"), lte(articles.publishedAt, sql`now()`)))
      .orderBy(asc(articles.publishedAt))
      .limit(5)
  ).map((row) => row.article);

export const shareDueOnX = (article: Article) => send(article);
