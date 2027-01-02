// The connection to the Facebook Page. Server only: this file reads the access token and the
// App Secret, so nothing in admin/ may import it, apart from its types. createPost is the only
// function that publishes anything, and site/sharing.ts decides when it may be called.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { FACEBOOK_PAGE_ID } from "./config.js";

const GRAPH = "https://graph.facebook.com/v27.0";
const NEEDED = ["pages_manage_posts", "pages_read_engagement", "pages_show_list"];
const PAGE_FIELDS = "id,name,link,is_published";

export interface Check {
  name: string;
  state: "ok" | "problem";
  detail: string;
}
export interface FacebookStatus {
  // True only when every check passed, so publishing could rely on this connection.
  ready: boolean;
  // Whether a new token can be exchanged, which needs the App ID and App Secret.
  canConnect: boolean;
  page: { name: string; link: string } | null;
  checks: Check[];
}

interface TokenInfo {
  is_valid?: boolean;
  type?: string;
  expires_at?: number;
  data_access_expires_at?: number;
  scopes?: string[];
  granular_scopes?: { scope: string; target_ids?: string[] }[];
  error?: { message?: string };
}
interface Page {
  id: string;
  name: string;
  link: string;
  is_published?: boolean;
  tasks?: string[];
  access_token?: string;
}
interface App {
  id: string;
  secret: string;
}

// Facebook refused the request, as opposed to being unreachable.
export class Refused extends Error {
  constructor(message: string, readonly code: number, readonly subcode = 0) {
    super(message);
  }
}
// The pasted token cannot be used. The message is meant for the administrator.
export class NotConnected extends Error {}

const setting = (name: string) => (Netlify.env.get(name) ?? "").trim();
const missingSettings = () => ["FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"].filter((name) => !setting(name));
const metaApp = (): App | null => (missingSettings().length ? null : { id: setting("FACEBOOK_APP_ID"), secret: setting("FACEBOOK_APP_SECRET") });
const appToken = (app: App) => `${app.id}|${app.secret}`;

async function request<T>(method: "GET" | "POST", path: string, query: Record<string, string>, bearer?: string, seconds = 10): Promise<T> {
  const values = new URLSearchParams(query);
  let response: Response;
  try {
    response = await fetch(`${GRAPH}/${path}${method === "GET" ? `?${values}` : ""}`, { method, body: method === "POST" ? values : undefined, headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, signal: AbortSignal.timeout(seconds * 1000) });
  } catch {
    // The original error is dropped on purpose: some of these addresses contain secrets.
    throw new Error("Facebook could not be reached.");
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string; code?: number; error_subcode?: number } }) | null;
  if (response.ok && body) return body;
  if (!body?.error || response.status >= 500) throw new Error(`Facebook answered ${response.status}.`);
  // Facebook's own words can repeat what was sent, so anything secret is taken out.
  const secrets = [bearer, query.input_token, query.fb_exchange_token, query.client_secret, setting("FACEBOOK_APP_SECRET")];
  const message = secrets.reduce<string>((text, secret) => (secret ? text.replaceAll(secret, "[hidden]") : text), body.error.message ?? "No reason given.");
  throw new Refused(message, body.error.code ?? 0, body.error.error_subcode);
}
const read = <T>(path: string, query: Record<string, string>, bearer?: string) => request<T>("GET", path, query, bearer);

// ---------- the saved connection ----------
// The Page token is encrypted with a key made from the App Secret, so the stored copy is
// useless without it. Previews can use the live site's connection but never replace it.
export const isProduction = () => Netlify.context?.deploy.context === "production";
const openStore = (name: string) => getStore({ name, consistency: "strong" });
const keyFrom = (app: App) => Buffer.from(hkdfSync("sha256", app.secret, "", "bossmannmedia facebook page token", 32));

interface Saved {
  sealed: string;
  savedAt: string;
}

async function save(token: string, app: App) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(app), iv);
  const text = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const saved: Saved = { sealed: Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64"), savedAt: new Date().toISOString() };
  await openStore(isProduction() ? "facebook" : "facebook-preview").setJSON("connection", saved);
}

async function readSaved(): Promise<Saved | null> {
  const own = isProduction() ? null : ((await openStore("facebook-preview").get("connection", { type: "json" })) as Saved | null);
  return own ?? ((await openStore("facebook").get("connection", { type: "json" })) as Saved | null);
}

function unseal({ sealed }: Saved, app: App) {
  const bytes = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(app), bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

// ---------- checks ----------
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" });

function permissionCheck({ scopes = [], granular_scopes = [] }: TokenInfo): Check {
  const name = "Permissions";
  const missing = NEEDED.filter((scope) => {
    // A permission can be limited to chosen Pages. Without a list, it covers all of them.
    const targets = granular_scopes.find((one) => one.scope === scope)?.target_ids;
    return !scopes.includes(scope) || (targets && !targets.includes(FACEBOOK_PAGE_ID));
  });
  return missing.length
    ? { name, state: "problem", detail: `Missing for this Page: ${missing.join(", ")}. Create a new token with these permissions and choose the BossmannMedia Page.` }
    : { name, state: "ok", detail: `Granted: ${NEEDED.join(", ")}.` };
}

const listPages = async (token: string, fields: string) => (await read<{ data: Page[] }>("me/accounts", { limit: "100", fields }, token)).data;

async function pageChecks(token: string, isPageToken: boolean): Promise<{ page: Page | null; checks: Check[] }> {
  let page: Page | undefined;
  try {
    page = isPageToken ? await read<Page>("me", { fields: PAGE_FIELDS }, token) : (await listPages(token, `${PAGE_FIELDS},tasks`)).find((one) => one.id === FACEBOOK_PAGE_ID);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { page: null, checks: [{ name: "Facebook Page", state: "problem", detail: `Facebook did not show the Page: ${error.message}` }] };
  }
  if (page?.id !== FACEBOOK_PAGE_ID) {
    return { page: null, checks: [{ name: "Facebook Page", state: "problem", detail: page ? `This token belongs to a different Page, ${page.name.trim()}.` : "This token does not give access to the BossmannMedia Page." }] };
  }
  const checks: Check[] = [
    page.is_published === false
      ? { name: "Facebook Page", state: "problem", detail: `${page.name.trim()} was found, but the Page is hidden from the public on Facebook.` }
      : { name: "Facebook Page", state: "ok", detail: `${page.name.trim()} was found and is public.` },
  ];
  // Facebook lists the role only for a user token. A Page token already stands for the Page.
  if (!isPageToken) {
    checks.push(
      page.tasks?.includes("CREATE_CONTENT")
        ? { name: "Role on the Page", state: "ok", detail: "The account behind this token may create posts." }
        : { name: "Role on the Page", state: "problem", detail: "The account behind this token may not create posts. Give it content access in the Page's settings." },
    );
  }
  return { page, checks };
}

// The app itself can inspect any of its tokens, even expired ones. Without the app's
// credentials, a token can only inspect itself, which fails once it has expired.
const inspect = async (token: string, app: App | null) => (await read<{ data: TokenInfo }>("debug_token", { input_token: token }, app ? appToken(app) : token)).data;

function expiryCheck({ expires_at }: TokenInfo, isPageToken: boolean): Check {
  const name = "Expiry";
  if (expires_at) return { name, state: "problem", detail: `The token stops working on ${date(expires_at)}, Nigerian time. Connect the Page again to get a Page token without an end date.` };
  return { name, state: "ok", detail: `${isPageToken ? "The Page token" : "The token"} has no end date. Changing the Facebook password or removing the app can still cancel it.` };
}

function approvalCheck({ data_access_expires_at: end }: TokenInfo): Check[] {
  if (!end) return [];
  const name = "Data access";
  return end * 1000 > Date.now()
    ? [{ name, state: "ok", detail: `Meta lets the app read data until ${date(end)}, Nigerian time. Connect the Page again before then to extend it.` }]
    : [{ name, state: "problem", detail: `Meta's approval for the app to read data ended on ${date(end)}, Nigerian time. Connect the Page again to renew it.` }];
}

// Everything that can be learned about one token. `origin` says where the token came from.
async function examine(token: string, app: App | null, origin: string): Promise<{ page: Page | null; checks: Check[] }> {
  const rejected = (detail: string) => ({ page: null, checks: [{ name: "Access token", state: "problem" as const, detail }] });
  let info: TokenInfo;
  try {
    info = await inspect(token, app);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    // 190 is Facebook's code for a token that is expired, cancelled or damaged; 463 means expired.
    if (error.subcode === 463) return rejected(`The token ${origin} has expired.`);
    return rejected(`Facebook did not accept the token ${origin}: ${error.message}`);
  }
  if (!info.is_valid) {
    const expired = info.expires_at && info.expires_at * 1000 <= Date.now();
    return rejected(expired ? `The token ${origin} expired on ${date(info.expires_at!)}, Nigerian time.` : `The token ${origin} no longer works. ${info.error?.message ?? "It was cancelled."}`);
  }

  const isPageToken = info.type === "PAGE";
  const { page, checks } = await pageChecks(token, isPageToken);
  return {
    page,
    checks: [
      { name: "Access token", state: "ok", detail: `Facebook accepts the token ${origin}.` },
      isPageToken
        ? { name: "Token type", state: "ok", detail: "This is a Page token." }
        : { name: "Token type", state: "problem", detail: "This is a user token for a personal account, not a Page token. Publishing as the Page needs the Page's own token." },
      expiryCheck(info, isPageToken),
      ...approvalCheck(info),
      permissionCheck(info),
      ...checks,
    ],
  };
}

async function appCheck(app: App | null): Promise<Check> {
  const name = "Meta app";
  if (!app) return { name, state: "problem", detail: `Missing in this project's environment variables: ${missingSettings().join(" and ")}. Without them, a token cannot be made long-lived. Deploy again after adding them.` };
  if (app.id === app.secret) return { name, state: "problem", detail: "FACEBOOK_APP_SECRET contains the App ID. Replace it with the App secret from App settings → Basic on developers.facebook.com, then deploy again." };
  try {
    const { name: title } = await read<{ name?: string }>(app.id, { fields: "id,name" }, appToken(app));
    return { name, state: "ok", detail: `Facebook accepts the App ID and App Secret${title ? ` of ${title}` : ""}.` };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { name, state: "problem", detail: `Facebook did not accept FACEBOOK_APP_ID with FACEBOOK_APP_SECRET: ${error.message}` };
  }
}

// The connection made in the dashboard comes first. FACEBOOK_PAGE_ACCESS_TOKEN is used only
// while there is none.
async function activeToken(app: App | null): Promise<{ token: string; origin: string; fromNetlify?: boolean } | { problem: string }> {
  const saved = await readSaved();
  if (saved) {
    try {
      if (app) return { token: unseal(saved, app), origin: `connected here on ${date(Date.parse(saved.savedAt) / 1000)}` };
    } catch {
      // Falls through: the App Secret is not the one the token was encrypted with.
    }
    return { problem: "The saved connection can only be opened with the App Secret it was made with. Restore FACEBOOK_APP_SECRET, or connect the Page again." };
  }
  const token = setting("FACEBOOK_PAGE_ACCESS_TOKEN");
  return token ? { token, origin: "saved in Netlify as FACEBOOK_PAGE_ACCESS_TOKEN", fromNetlify: true } : { problem: "The Page is not connected yet." };
}

export async function checkFacebook(): Promise<FacebookStatus> {
  const app = metaApp();
  const [active, first] = await Promise.all([activeToken(app), appCheck(app)]);
  const appWorks = first.state === "ok";
  const { page, checks } = "problem" in active ? { page: null, checks: [{ name: "Access token", state: "problem" as const, detail: active.problem }] } : await examine(active.token, appWorks ? app : null, active.origin);
  // A token in Netlify that still works but has an end date is made lasting straight away. After
  // that there is a saved connection, so this happens once.
  if (appWorks && "fromNetlify" in active && checks.some((check) => check.name === "Expiry" && check.state === "problem")) {
    try {
      await connectFacebook(active.token);
      return checkFacebook();
    } catch (error) {
      // The checks below already say what is wrong with this token.
      if (!(error instanceof NotConnected)) throw error;
    }
  }
  const all = [first, ...checks];
  return { ready: all.every((check) => check.state === "ok"), canConnect: appWorks, page: page && { name: page.name.trim(), link: page.link }, checks: all };
}

// Turns a fresh token from Meta's tools into a Page token without an end date, the way Meta
// documents it: short-lived user token, then long-lived user token, then Page token. Only the
// Page token is kept, and only when it passes every check, so a bad token never replaces a
// working connection.
export async function connectFacebook(pasted: string) {
  const app = metaApp();
  if (!app) throw new NotConnected(`Add ${missingSettings().join(" and ")} to this project's environment variables, then deploy again.`);
  try {
    const info = await inspect(pasted, app);
    if (!info.is_valid) throw new NotConnected("That token has expired or was cancelled. Generate a new one and paste it straight away.");

    let token = pasted;
    if (info.expires_at) {
      token = (await read<{ access_token: string }>("oauth/access_token", { grant_type: "fb_exchange_token", client_id: app.id, client_secret: app.secret, fb_exchange_token: pasted })).access_token;
    }
    if (info.type !== "PAGE") {
      const page = (await listPages(token, "id,tasks,access_token")).find((one) => one.id === FACEBOOK_PAGE_ID);
      if (!page?.access_token) throw new NotConnected("That token does not give access to the BossmannMedia Page. Generate a new one and choose the Page when Facebook asks.");
      if (!page.tasks?.includes("CREATE_CONTENT")) throw new NotConnected("The account behind that token may not create posts. Give it content access in the Page's settings.");
      token = page.access_token;
    }

    const problems = (await examine(token, app, "made from the one you pasted")).checks.filter((check) => check.state === "problem");
    if (problems.length) throw new NotConnected(problems.map((check) => check.detail).join(" "));
    await save(token, app);
  } catch (error) {
    if (error instanceof Refused) throw new NotConnected(`Facebook did not accept that token: ${error.message}`);
    throw error;
  }
}

// ---------- posting ----------
// The Page token for publishing. Throws NotConnected with words for the editor when there is none.
export async function pageToken(): Promise<string> {
  let active = await activeToken(metaApp());
  if ("fromNetlify" in active) {
    // Exchanges the token from Netlify for a lasting one when that is possible.
    await checkFacebook();
    active = await activeToken(metaApp());
  }
  if ("problem" in active) throw new NotConnected(active.problem);
  return active.token;
}

// Makes Facebook read the article page again, so the post shows its current headline and photo.
// This does not publish anything.
export const refreshLink = (token: string, link: string) => request("POST", "", { id: link, scrape: "true" }, token, 7);

// Publishes on the Page and returns Facebook's number for the post.
export async function createPost(token: string, message: string, link: string) {
  if (!isProduction()) throw new Error("Only the live site may publish to Facebook.");
  const { id } = await request<{ id?: string }>("POST", `${FACEBOOK_PAGE_ID}/feed`, { message, link }, token, 15);
  if (!id || !/^\d+(_\d+)?$/.test(id)) throw new Error("Facebook did not return the number of the post.");
  return id;
}

interface Post {
  id: string;
  message?: string;
  created_time: string;
}

// Looks for a post with this link among the Page's posts since that moment, newest first.
export async function findPost(token: string, link: string, since: Date) {
  let after = "";
  for (let n = 0; n < 5; n++) {
    const { data, paging } = await read<{ data: Post[]; paging?: { next?: string; cursors?: { after?: string } } }>(`${FACEBOOK_PAGE_ID}/published_posts`, { fields: "id,message,created_time", limit: "100", ...(after && { after }) }, token);
    const found = data.find((post) => post.message?.includes(link));
    if (found) return found.id;
    const last = data.at(-1);
    after = (paging?.next && paging.cursors?.after) || "";
    if (!last || !after || Date.parse(last.created_time) < since.getTime()) return null;
  }
  throw new Error("The Page has too many new posts to search.");
}
