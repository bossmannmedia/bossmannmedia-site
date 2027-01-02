// The connection to the X account. Server only: this file reads the Client Secret and the
// tokens, so nothing in admin/ may import it, apart from its types. createXPost is the only
// function that publishes anything, and site/x-sharing.ts decides when it may be called.
//
// The login is OAuth 2.0 with PKCE: startLogin sends the administrator to X, and X sends them
// back to netlify/functions/x-callback.mts, which calls finishLogin.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { xAccount } from "../db/schema.js";
import { SITE } from "./config.js";
import { isProduction } from "./facebook.js";

const API = "https://api.x.com/2";
const AUTHORIZE = "https://x.com/i/oauth2/authorize";
// Must be the same, letter for letter, as the callback address in the X app's settings.
const CALLBACK = `${SITE}/.netlify/functions/x-callback`;
// offline.access lets the connection last, and media allows uploading the featured image.
const SCOPES = ["tweet.read", "tweet.write", "users.read", "media", "offline.access"];
const MINUTE = 60_000;

export interface XStatus {
  // Names of environment variables without a value.
  missing: string[];
  // False on previews, because X only sends people back to the live website.
  live: boolean;
  connected: boolean;
  username: string;
  connectedAt: string | null;
  // Why the connection does not work, in words for the administrator.
  problem: string;
  auto: boolean;
  callback: string;
}

// X answered and refused, so nothing was done.
export class XRefused extends Error {
  constructor(message: string, readonly status: number, readonly type: string) {
    super(message);
  }
}
// There is no working connection. The message is meant for the administrator.
export class XNotConnected extends Error {}

// ---------- settings and encryption ----------
const setting = (name: string) => (Netlify.env.get(name) ?? "").trim();
const missingSettings = () => ["X_CLIENT_ID", "X_CLIENT_SECRET"].filter((name) => !setting(name));

const keyFor = (purpose: string) => Buffer.from(hkdfSync("sha256", setting("X_CLIENT_SECRET"), "", `bossmannmedia x ${purpose}`, 32));

function seal(text: string, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(purpose), iv);
  const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url");
}

// Throws when the text was changed or the Client Secret is not the one it was sealed with.
function unseal(sealed: string, purpose: string) {
  const bytes = Buffer.from(sealed, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(purpose), bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

// ---------- requests ----------
async function answerOf<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error("X could not be reached.");
  }
  const body = (await response.json().catch(() => null)) as (T & { title?: string; detail?: string; type?: string; error?: string }) | null;
  if (response.ok && body) return body;
  // After one of these answers, X may still have done what was asked.
  if (response.ok || response.status >= 500 || response.status === 408 || response.status === 409) throw new Error(`X answered ${response.status} without a clear result.`);
  // `error` comes from the login service, and the other fields from the rest of X.
  throw new XRefused(body?.detail ?? body?.title ?? body?.error ?? `X answered ${response.status}.`, response.status, (body?.type ?? body?.error ?? "").split("/").at(-1)!);
}

const call = <T>(token: string, path: string, init: RequestInit = {}, signal = AbortSignal.timeout(8_000)) => answerOf<T>(`${API}/${path}`, { ...init, signal, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
const asJson = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

const login = <T>(path: "token" | "revoke", values: Record<string, string>) =>
  answerOf<T>(`${API}/oauth2/${path}`, {
    method: "POST",
    body: new URLSearchParams(values),
    headers: { Authorization: `Basic ${Buffer.from(`${setting("X_CLIENT_ID")}:${setting("X_CLIENT_SECRET")}`).toString("base64")}` },
    signal: AbortSignal.timeout(8_000),
  });

interface Tokens {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

const sealedTokens = (tokens: Tokens) => ({
  accessToken: seal(tokens.access_token!, "token"),
  accessExpiresAt: new Date(Date.now() + (tokens.expires_in ?? 7200) * 1000),
  // X gives a new refresh token each time. Without one, the earlier one stays.
  ...(tokens.refresh_token && { refreshToken: seal(tokens.refresh_token, "token") }),
});

// ---------- logging in ----------
const LOGIN_COOKIE = "__Host-bm_x_login";
const loginCookie = (value: string, seconds: number) => `${LOGIN_COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
export const endedLoginCookie = loginCookie("", 0);
export const readLoginCookie = (cookies: { get: (name: string) => string | undefined }) => cookies.get(LOGIN_COOKIE);

interface Login {
  state: string;
  verifier: string;
  session: string;
  expires: number;
}

// The secrets of this login stay in an encrypted cookie, so only the browser that started it
// can finish it. The cookie is Lax because it has to arrive when X sends the browser back.
export function startLogin(session: string) {
  const missing = missingSettings();
  if (missing.length) throw new XNotConnected(`Add ${missing.join(" and ")} to this project's environment variables, then deploy again.`);
  if (!isProduction()) throw new XNotConnected("This is a preview of the website. Connect X from bossmannmedia.org, because X only sends you back there.");
  const values: Login = { state: randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url"), session, expires: Date.now() + 10 * MINUTE };
  const query = {
    response_type: "code",
    client_id: setting("X_CLIENT_ID"),
    redirect_uri: CALLBACK,
    scope: SCOPES.join(" "),
    state: values.state,
    code_challenge: createHash("sha256").update(values.verifier).digest("base64url"),
    code_challenge_method: "S256",
  };
  // X documents spaces as %20, which URLSearchParams would write as a plus sign.
  return { url: `${AUTHORIZE}?${new URLSearchParams(query).toString().replaceAll("+", "%20")}`, cookie: loginCookie(seal(JSON.stringify(values), "login"), 600) };
}

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

// What the dashboard shows after coming back from X. admin/x.ts has the words for each.
export type LoginResult = "connected" | "cancelled" | "expired" | "credentials" | "permissions" | "failed";

export async function finishLogin(query: URLSearchParams, cookie: string | undefined, isActive: (session: string) => Promise<boolean>): Promise<LoginResult> {
  if (!cookie || missingSettings().length || !isProduction()) return "expired";
  let started: Login;
  try {
    started = JSON.parse(unseal(cookie, "login")) as Login;
  } catch {
    return "expired";
  }
  if (!same(query.get("state") ?? "", started.state) || started.expires < Date.now() || !(await isActive(started.session))) return "expired";
  if (query.get("error")) return query.get("error") === "access_denied" ? "cancelled" : "failed";
  const code = query.get("code");
  if (!code) return "failed";

  let tokens: Tokens;
  try {
    tokens = await login<Tokens>("token", { grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: started.verifier });
  } catch (error) {
    console.error("X did not complete the login:", error instanceof XRefused ? `${error.status} ${error.type}` : "no clear answer");
    return error instanceof XRefused && error.status === 401 ? "credentials" : "failed";
  }
  if (!tokens.access_token || !tokens.refresh_token) return "permissions";
  const granted = tokens.scope?.split(" ");
  if (granted && !["tweet.write", "users.read"].every((scope) => granted.includes(scope))) return "permissions";

  try {
    const { data } = await call<{ data: { id: string; username: string } }>(tokens.access_token, "users/me");
    const values = { ...sealedTokens(tokens), userId: data.id, username: data.username, connectedAt: new Date(), problem: "" };
    await db.insert(xAccount).values({ id: 1, ...values }).onConflictDoUpdate({ target: xAccount.id, set: values });
    return "connected";
  } catch (error) {
    console.error("The X account could not be saved:", error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

// ---------- using the connection ----------
const readAccount = async () => (await db.select().from(xAccount).where(eq(xAccount.id, 1)).limit(1))[0];
const RECONNECT = "X no longer accepts the connection. It may have been removed in the X account's settings.";
const WRONG_SECRET = "The saved connection can only be opened with the Client Secret it was made with. Restore X_CLIENT_SECRET, or connect the account again.";

// Called when X refuses a token that should still work.
export const markBroken = () => db.update(xAccount).set({ problem: RECONNECT }).where(eq(xAccount.id, 1));

// A token that works for at least five more minutes, and the account it belongs to. A refresh
// token works only once, so the row is locked while a new one is fetched. For the same reason,
// previews must never do this: they have a copy of the row, and would cut off the live site.
export async function xAccess(): Promise<{ token: string; userId: string }> {
  if (!isProduction()) throw new XNotConnected("This is a preview of the website, so it does not use the connection to X.");
  const missing = missingSettings();
  if (missing.length) throw new XNotConnected(`Missing in this project's environment variables: ${missing.join(" and ")}.`);

  type Row = NonNullable<Awaited<ReturnType<typeof readAccount>>>;
  const usable = (row: Row | undefined) => {
    if (!row?.accessToken || !row.refreshToken || !row.userId) throw new XNotConnected("No X account is connected yet.");
    if (row.problem) throw new XNotConnected(row.problem);
    return row.accessExpiresAt!.getTime() - Date.now() > 5 * MINUTE;
  };
  const open = (sealed: string) => {
    try {
      return unseal(sealed, "token");
    } catch {
      throw new XNotConnected(WRONG_SECRET);
    }
  };

  const account = await readAccount();
  if (usable(account)) return { token: open(account!.accessToken!), userId: account!.userId! };

  const renewed = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(xAccount).where(eq(xAccount.id, 1)).for("update");
    // Another request may have renewed it while this one waited for the lock.
    if (usable(row)) return { token: open(row!.accessToken!), userId: row!.userId! };
    try {
      const tokens = await login<Tokens>("token", { grant_type: "refresh_token", refresh_token: open(row!.refreshToken!) });
      if (!tokens.access_token) throw new Error("X did not return a token.");
      await tx.update(xAccount).set(sealedTokens(tokens)).where(eq(xAccount.id, 1));
      return { token: tokens.access_token, userId: row!.userId! };
    } catch (error) {
      if (!(error instanceof XRefused)) throw error;
      console.error("X did not renew the connection:", error.status, error.type);
      if (error.status === 401) return { problem: "X did not accept X_CLIENT_ID with X_CLIENT_SECRET. Check both in the X Developer Console, then deploy again." };
      if (error.status !== 400) throw error;
      await tx.update(xAccount).set({ problem: RECONNECT }).where(eq(xAccount.id, 1));
      return { problem: RECONNECT };
    }
  });
  if ("problem" in renewed) throw new XNotConnected(renewed.problem);
  return renewed;
}

// What is known without asking X, because X charges for most requests.
export async function xStatus(): Promise<XStatus> {
  const row = await readAccount();
  const connected = Boolean(row?.refreshToken);
  return { missing: missingSettings(), live: isProduction(), connected, username: row?.username ?? "", connectedAt: row?.connectedAt?.toISOString() ?? null, problem: connected ? row!.problem : "", auto: row?.autoPublish ?? true, callback: CALLBACK };
}

// Asks X whether the connection works. This reads the account's name and publishes nothing.
export async function checkX(): Promise<XStatus> {
  try {
    const { token } = await xAccess();
    const { data } = await call<{ data: { username: string } }>(token, "users/me");
    await db.update(xAccount).set({ username: data.username }).where(eq(xAccount.id, 1));
  } catch (error) {
    if (error instanceof XRefused && error.status === 401) await markBroken();
    else if (error instanceof XNotConnected || error instanceof XRefused) return { ...(await xStatus()), problem: error.message };
    else throw error;
  }
  return xStatus();
}

export const setAuto = (autoPublish: boolean) => db.insert(xAccount).values({ id: 1, autoPublish }).onConflictDoUpdate({ target: xAccount.id, set: { autoPublish } });

// Forgets the tokens here and asks X to cancel them. Returns false when X did not confirm that.
export async function disconnectX() {
  const row = await readAccount();
  await db.update(xAccount).set({ userId: null, username: null, accessToken: null, refreshToken: null, accessExpiresAt: null, connectedAt: null, problem: "" }).where(eq(xAccount.id, 1));
  if (!row?.refreshToken || !isProduction()) return true;
  try {
    await login("revoke", { token: unseal(row.refreshToken, "token") });
    return true;
  } catch {
    console.warn("X did not confirm that the connection was cancelled.");
    return false;
  }
}

// ---------- posting ----------
// Uploads a photo for a post that follows, with its description for people who cannot see it.
export async function uploadXPhoto(token: string, photo: Blob, description: string, signal: AbortSignal) {
  if (!isProduction()) throw new Error("Only the live site may send anything to X.");
  const form = new FormData();
  form.append("media_category", "tweet_image");
  form.append("media", photo, `photo.${photo.type.split("/")[1]}`);
  const { data } = await call<{ data?: { id?: string } }>(token, "media/upload", { method: "POST", body: form }, signal);
  if (!data?.id) throw new Error("X did not return the number of the photo.");
  // A photo without its description is still better than no photo.
  if (description) await call(token, "media/metadata", asJson({ id: data.id, metadata: { alt_text: { text: description } } }), signal).catch((error) => console.warn("X did not save the photo's description:", error instanceof Error ? error.message : "unknown error"));
  return data.id;
}

// Publishes on X and returns X's number for the post.
export async function createXPost(token: string, text: string, photoId: string | null) {
  if (!isProduction()) throw new Error("Only the live site may publish to X.");
  const { data } = await call<{ data?: { id?: string } }>(token, "tweets", asJson({ text, ...(photoId && { media: { media_ids: [photoId] } }) }), AbortSignal.timeout(10_000));
  if (!data?.id || !/^\d+$/.test(data.id)) throw new Error("X did not return the number of the post.");
  return data.id;
}

interface Post {
  id: string;
  entities?: { urls?: { expanded_url?: string | null; unwound_url?: string | null }[] };
}

// Looks for a post with this link among the account's posts since that moment.
export async function findXPost({ token, userId }: { token: string; userId: string }, link: string, since: Date) {
  let next = "";
  for (let n = 0; n < 5; n++) {
    const query = new URLSearchParams({ max_results: "100", start_time: `${since.toISOString().slice(0, 19)}Z`, exclude: "replies,retweets", "tweet.fields": "entities", ...(next && { pagination_token: next }) });
    const { data = [], meta } = await call<{ data?: Post[]; meta?: { next_token?: string } }>(token, `users/${userId}/tweets?${query}`);
    const found = data.find((post) => post.entities?.urls?.some((url) => [url.expanded_url, url.unwound_url].some((address) => address?.split(/[?#]/)[0] === link)));
    if (found) return found.id;
    next = meta?.next_token ?? "";
    if (!next) return null;
  }
  throw new Error("The account has too many new posts to search.");
}
