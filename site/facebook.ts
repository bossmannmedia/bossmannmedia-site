// Checks the connection to the Facebook Page. Server only: this file reads the access token,
// so nothing in admin/ may import it, apart from its types. It only ever sends GET requests,
// so it cannot publish, change or delete anything on Facebook.
import { FACEBOOK_PAGE_ID } from "./config.js";

const GRAPH = "https://graph.facebook.com/v27.0";
const NEEDED = ["pages_manage_posts", "pages_read_engagement", "pages_show_list"];

export interface Check {
  name: string;
  state: "ok" | "problem";
  detail: string;
}
export interface FacebookStatus {
  // True only when every check passed, so publishing could rely on this connection.
  ready: boolean;
  page: { name: string; link: string } | null;
  checks: Check[];
}

interface TokenInfo {
  is_valid?: boolean;
  type?: string;
  expires_at?: number;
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
}

// Facebook refused the request, as opposed to being unreachable.
class Refused extends Error {
  constructor(message: string, readonly code: number) {
    super(message);
  }
}

async function read<T>(path: string, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  } catch {
    // The original error is dropped on purpose: one address below contains the token.
    throw new Error("Facebook could not be reached.");
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string; code?: number } }) | null;
  if (response.ok && body) return body;
  if (!body?.error || response.status >= 500) throw new Error(`Facebook answered ${response.status}.`);
  throw new Refused((body.error.message ?? "No reason given.").replaceAll(token, "[hidden]"), body.error.code ?? 0);
}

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

async function pageChecks(token: string, isPageToken: boolean): Promise<{ page: Page | null; checks: Check[] }> {
  const fields = "id,name,link,is_published";
  let page: Page | undefined;
  try {
    if (isPageToken) {
      page = await read<Page>(`me?fields=${fields}`, token);
    } else {
      const { data } = await read<{ data: Page[] }>(`me/accounts?limit=100&fields=${fields},tasks`, token);
      page = data.find((one) => one.id === FACEBOOK_PAGE_ID);
    }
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

export async function checkFacebook(): Promise<FacebookStatus> {
  const token = (Netlify.env.get("FACEBOOK_PAGE_ACCESS_TOKEN") ?? "").trim();
  const failed = (name: string, detail: string): FacebookStatus => ({ ready: false, page: null, checks: [{ name, state: "problem", detail }] });
  if (!token) return failed("Access token", "FACEBOOK_PAGE_ACCESS_TOKEN has no value here. Add it to this project's environment variables, then deploy again.");

  let info: TokenInfo;
  try {
    // Facebook only accepts the token being inspected as part of the address.
    info = (await read<{ data: TokenInfo }>(`debug_token?input_token=${encodeURIComponent(token)}`, token)).data;
  } catch (error) {
    // 190 is Facebook's code for a token that is expired, cancelled or damaged.
    if (error instanceof Refused && error.code === 190) return failed("Access token", `Facebook rejected the token: ${error.message}`);
    throw error;
  }
  if (!info.is_valid) return failed("Access token", `The token no longer works. ${info.error?.message ?? "It has expired or was cancelled."}`);

  const isPageToken = info.type === "PAGE";
  const checks: Check[] = [
    { name: "Access token", state: "ok", detail: "Facebook accepts the token." },
    isPageToken
      ? { name: "Token type", state: "ok", detail: "This is a Page token." }
      : { name: "Token type", state: "problem", detail: "This is a user token for a personal account, not a Page token. Publishing as the Page needs the Page's own token." },
    info.expires_at
      ? { name: "Expiry", state: "problem", detail: `The token stops working on ${date(info.expires_at)}, Nigerian time. Replace it with a long-lived Page token, which has no end date.` }
      : { name: "Expiry", state: "ok", detail: "The token has no end date. Changing the Facebook password or removing the app can still cancel it." },
    permissionCheck(info),
  ];
  const { page, checks: more } = await pageChecks(token, isPageToken);
  checks.push(...more);
  return { ready: checks.every((check) => check.state === "ok"), page: page && { name: page.name.trim(), link: page.link }, checks };
}
