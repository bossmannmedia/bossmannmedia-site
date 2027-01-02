// Newsroom logins. Netlify Identity holds the account and checks the password. The browser
// then gets a random session cookie that its scripts cannot read, and every /api/admin
// function calls requireAdmin before doing anything.
import { createHash, randomBytes } from "node:crypto";
import type { Context } from "@netlify/functions";
import { admin, AuthError, getIdentityConfig } from "@netlify/identity";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { adminSessions, authAttempts } from "../db/schema.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SESSION_IDLE = 7 * DAY;
const SESSION_LONGEST = 30 * DAY;
const COOKIE = "__Host-bm_session";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
export const refuse = (error: string, status: number, headers?: Record<string, string>) => json({ error }, status, headers);
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

// Browsers always send Origin with a change request, so this stops other websites from
// making changes with a signed-in administrator's cookie.
export const fromThisSite = (req: Request) => req.headers.get("origin") === new URL(req.url).origin;
export const WRONG_ORIGIN = "This request did not come from the BossmannMedia dashboard.";

// ---------- Netlify Identity ----------
export const isAdmin = (roles: unknown) => Array.isArray(roles) && roles.includes("admin");

export async function identity(path: string, init: RequestInit = {}) {
  const base = getIdentityConfig()?.url;
  if (!base) throw new Error("Netlify Identity is not available to this function.");
  return fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
}

// ---------- sessions ----------
const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
export const endedCookie = { "Set-Cookie": cookie("", 0) };

export async function startSession(user: { id: string; email: string }) {
  const token = randomBytes(32).toString("base64url");
  await db.delete(adminSessions).where(lt(adminSessions.expiresAt, sql`now()`));
  await db.insert(adminSessions).values({ tokenHash: hash(token), userId: user.id, email: user.email, expiresAt: new Date(Date.now() + SESSION_IDLE) });
  return { "Set-Cookie": cookie(token, SESSION_LONGEST / 1000) };
}

export async function endSession(context: Context) {
  const token = context.cookies.get(COOKIE);
  if (token) await db.delete(adminSessions).where(eq(adminSessions.tokenHash, hash(token)));
}

// For the X login, which comes back from another website. The session cookie is SameSite=Strict,
// so it does not arrive there, and the login is tied to this identifier instead.
export const sessionId = (context: Context) => hash(context.cookies.get(COOKIE) ?? "");
export const sessionIsActive = async (id: string) =>
  (await db.select({ id: adminSessions.userId }).from(adminSessions).where(and(eq(adminSessions.tokenHash, id), gt(adminSessions.expiresAt, sql`now()`))).limit(1)).length > 0;

export const endAllSessions = (userId: string) => db.delete(adminSessions).where(eq(adminSessions.userId, userId));

export async function requireAdmin(req: Request, context: Context): Promise<{ email: string } | Response> {
  if (req.method !== "GET" && !fromThisSite(req)) return refuse(WRONG_ORIGIN, 403);

  const token = context.cookies.get(COOKIE);
  if (!token) return refuse("Please log in.", 401);
  const mine = eq(adminSessions.tokenHash, hash(token));
  const now = Date.now();
  try {
    const [session] = await db.select().from(adminSessions).where(and(mine, gt(adminSessions.expiresAt, sql`now()`))).limit(1);
    if (!session) return refuse("Your login has ended. Please log in again.", 401, endedCookie);

    // Once a minute at most, so a removed account or role loses access almost at once.
    if (now - session.checkedAt.getTime() > MINUTE) {
      let allowed: boolean;
      try {
        allowed = isAdmin((await admin.getUser(session.userId)).roles);
      } catch (error) {
        if (!(error instanceof AuthError) || error.status !== 404) throw error;
        allowed = false;
      }
      if (!allowed) {
        await endAllSessions(session.userId);
        return refuse("This account no longer has administrator access.", 403, endedCookie);
      }
      const expiresAt = new Date(Math.min(now + SESSION_IDLE, session.createdAt.getTime() + SESSION_LONGEST));
      await db.update(adminSessions).set({ checkedAt: new Date(now), expiresAt }).where(mine);
    }
    return { email: session.email };
  } catch (error) {
    console.error("A login could not be checked:", error);
    return refuse("Your login could not be checked. Please try again.", 503);
  }
}

// ---------- slowing down guesses ----------
type Limit = { subject: string; most: number };

// Records the attempt before counting, so a burst of simultaneous guesses cannot slip through.
// Returns false when any limit for the last 15 minutes has been passed. A refused attempt is
// not kept, so trying again during the wait does not make the wait longer.
export async function allowAttempt(action: string, limits: Limit[]) {
  await db.delete(authAttempts).where(lt(authAttempts.createdAt, sql`now() - interval '1 day'`));
  const subjects = limits.map((limit) => hash(limit.subject));
  const added = await db.insert(authAttempts).values(subjects.map((subject) => ({ action, subject }))).returning({ id: authAttempts.id });
  const rows = await db
    .select({ subject: authAttempts.subject, count: sql<number>`count(*)::int` })
    .from(authAttempts)
    .where(and(eq(authAttempts.action, action), inArray(authAttempts.subject, subjects), gt(authAttempts.createdAt, sql`now() - interval '15 minutes'`)))
    .groupBy(authAttempts.subject);
  const allowed = limits.every((limit, i) => (rows.find((row) => row.subject === subjects[i])?.count ?? 0) <= limit.most);
  if (!allowed) await db.delete(authAttempts).where(inArray(authAttempts.id, added.map(({ id }) => id)));
  return allowed;
}

export const forgetAttempts = (action: string, subjects: string[]) => db.delete(authAttempts).where(and(eq(authAttempts.action, action), inArray(authAttempts.subject, subjects.map(hash))));
