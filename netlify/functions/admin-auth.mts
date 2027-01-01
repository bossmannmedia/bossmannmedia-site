// Logging in and out, password reset, and creating or recovering the administrator account.
import { timingSafeEqual } from "node:crypto";
import type { Config, Context } from "@netlify/functions";
import { admin, type User } from "@netlify/identity";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { allowAttempt, endAllSessions, endedCookie, endSession, forgetAttempts, fromThisSite, hash, identity, isAdmin, json, refuse, requireAdmin, startSession, WRONG_ORIGIN } from "../../site/auth.js";
import { SITE } from "../../site/config.js";

type Input = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const emailIn = (input: Input) => text(input.email).trim().toLowerCase();
const asJson = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
const WAIT = { "Retry-After": "900" };

// Identity hashes with bcrypt, which cannot use more than 72 bytes.
function passwordProblem(password: string) {
  if (password.length < 12) return "Use a password of at least 12 characters.";
  if (Buffer.byteLength(password) > 72) return "That password is too long. Keep it under 72 characters.";
  return null;
}

async function allUsers() {
  const users: User[] = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await admin.listUsers({ page, perPage: 100 });
    users.push(...batch);
    if (batch.length < 100) break;
  }
  return users;
}

async function logIn(input: Input, context: Context) {
  const email = emailIn(input);
  const password = text(input.password);
  if (!email || !password) return refuse("Enter your email and password.", 422);

  const subjects = [`ip:${context.ip}`, `email:${email}`];
  if (!(await allowAttempt("login", [{ subject: subjects[0]!, most: 10 }, { subject: subjects[1]!, most: 20 }]))) {
    return refuse("Too many login attempts. Wait 15 minutes, or reset your password.", 429, WAIT);
  }

  const response = await identity("/token", { method: "POST", body: new URLSearchParams({ grant_type: "password", username: email, password }) });
  const result = (await response.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (response.status === 429) return refuse("The login service is busy. Wait a few minutes, then try again.", 429);
  if (response.status >= 500) throw new Error(`Identity answered ${response.status} to a login.`);
  if (!response.ok || !result.access_token) {
    if (/not confirmed/i.test(result.error_description ?? "")) return refuse("This account's email address was never confirmed. Use the setup code to recover it.", 403);
    return refuse("That email and password do not match.", 401);
  }

  const bearer = { Authorization: `Bearer ${result.access_token}` };
  const account = await identity("/user", { headers: bearer });
  if (!account.ok) throw new Error(`Identity answered ${account.status} when asked for the account.`);
  const user = (await account.json()) as { id: string; email: string; app_metadata?: { roles?: unknown } };
  // The dashboard uses its own session, so Identity's login is not needed any longer.
  context.waitUntil(identity("/logout", { method: "POST", headers: bearer }).catch(() => {}));

  if (!isAdmin(user.app_metadata?.roles)) return refuse("Your password is right, but this account does not have administrator access. Use the setup code to restore it.", 403);
  await forgetAttempts("login", subjects);
  return json({ email: user.email }, 200, await startSession(user));
}

async function sendReset(input: Input, context: Context) {
  const email = emailIn(input);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return refuse("Enter a valid email address.", 422);
  if (!(await allowAttempt("reset-email", [{ subject: `ip:${context.ip}`, most: 5 }]))) return refuse("Too many requests. Wait 15 minutes, then try again.", 429, WAIT);

  // The answer and its timing are the same for every address, so this form does not reveal
  // who the administrator is. A failure to send is reported, and the log says what happened.
  const pause = new Promise((resolve) => setTimeout(resolve, 2500));
  const user = (await allUsers()).find((one) => one.email?.toLowerCase() === email && isAdmin(one.roles));
  if (!user) {
    console.warn("A password reset was requested for an address that is not an administrator.");
  } else {
    // Identity sends its link to the page named in Referer.
    const response = await identity("/recover", asJson("POST", { email: user.email }, { Referer: `${SITE}/admin/` }));
    if (response.status === 429) {
      console.warn("A reset email was requested within 15 minutes of the last one, so no new email was sent.");
    } else {
      const sentAt = response.ok ? Date.parse((await admin.getUser(user.id)).recoverySentAt ?? "") : NaN;
      // Identity only records this time after its mail server has accepted the message.
      if (!(Date.now() - sentAt < 2 * 60_000)) {
        console.error(`The reset email was not sent. Identity answered ${response.status}.`);
        return refuse("The reset email could not be sent. Try again shortly, or use your setup code instead.", 502);
      }
      console.info("The mail server accepted a password reset email.");
    }
  }
  await pause;
  return json({ ok: true });
}

// Identity's links work once and for 24 hours. Using one, or asking for another, cancels it.
async function setNewPassword(input: Input, context: Context) {
  const token = text(input.token).trim();
  const password = text(input.password);
  const problem = passwordProblem(password);
  if (problem) return refuse(problem, 422);
  if (!token) return refuse("That link is incomplete. Open the newest email again.", 422);
  if (!(await allowAttempt("reset-password", [{ subject: `ip:${context.ip}`, most: 10 }]))) return refuse("Too many attempts. Wait 15 minutes, then try again.", 429, WAIT);

  const invited = input.kind === "invite";
  const response = await identity("/verify", asJson("POST", invited ? { type: "signup", token, password } : { type: "recovery", token }));
  if (response.status >= 500) throw new Error(`Identity answered ${response.status} to a reset link.`);
  if (!response.ok) return refuse("That link has expired or was already used. Ask for a new one.", 410);

  const { access_token } = (await response.json()) as { access_token: string };
  const bearer = { Authorization: `Bearer ${access_token}` };
  const saved = await identity("/user", invited ? { headers: bearer } : asJson("PUT", { password }, bearer));
  if (!saved.ok) {
    console.error(`The new password was not saved. Identity answered ${saved.status}.`);
    return refuse("The new password could not be saved. Ask for a new link and try again.", 502);
  }
  const user = (await saved.json()) as { id: string; email: string };
  await endAllSessions(user.id);
  await forgetAttempts("login", [`ip:${context.ip}`, `email:${user.email.toLowerCase()}`]);
  context.waitUntil(identity("/logout", { method: "POST", headers: bearer }).catch(() => {}));
  return json({ email: user.email }, 200, endedCookie);
}

const setupCode = () => (Netlify.env.get("ADMIN_SETUP_CODE") ?? "").trim();
const hasCode = () => setupCode().length >= 12;

// With the setup code, this creates the one administrator. If that administrator already
// exists, it sets a new password instead, which is the way back in when email does not work.
async function setUp(input: Input, context: Context) {
  if (!hasCode()) return refuse("This project has no setup code of at least 12 characters yet. Add ADMIN_SETUP_CODE to its environment variables, then deploy again.", 503);
  if (!(await allowAttempt("setup", [{ subject: `ip:${context.ip}`, most: 5 }, { subject: "everyone", most: 20 }]))) return refuse("Too many attempts. Wait 15 minutes, then try again.", 429, WAIT);
  if (!timingSafeEqual(Buffer.from(hash(text(input.code).trim())), Buffer.from(hash(setupCode())))) {
    return refuse("That setup code does not match the one saved in Netlify. Capital letters matter. A changed code only works after the next deploy.", 403);
  }

  const email = emailIn(input);
  const password = text(input.password);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return refuse("Enter a valid email address.", 422);
  const problem = passwordProblem(password);
  if (problem) return refuse(problem, 422);

  return db.transaction(async (tx) => {
    // One at a time, so two requests together cannot make two administrators.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bossmannmedia-admin-setup'))`);
    const users = await allUsers();
    const earlier = users.find((user) => user.email?.toLowerCase() === email);
    if (users.some((user) => isAdmin(user.roles) && user !== earlier)) return refuse("An administrator with a different email address already exists. Use that address here to set a new password for it.", 409);

    // Identity ignores roles when it creates an account, so the role is always added with an
    // update. An account left without its role by an earlier attempt is repaired the same way.
    const { id } = earlier ?? (await admin.createUser({ email, password }));
    await admin.updateUser(id, { password, confirm: true, app_metadata: { ...earlier?.appMetadata, roles: [...new Set([...(earlier?.roles ?? []), "admin"])] } });
    const account = await admin.getUser(id);
    if (!isAdmin(account.roles)) throw new Error("Identity did not save the administrator role.");

    await endAllSessions(id);
    await forgetAttempts("setup", [`ip:${context.ip}`, "everyone"]);
    await forgetAttempts("login", [`ip:${context.ip}`, `email:${email}`]);
    return json({ email }, 200, await startSession({ id, email }));
  });
}

export default async (req: Request, context: Context) => {
  const action = `${req.method} ${new URL(req.url).pathname.replace(/^\/api\/admin\/|\/$/g, "")}`;
  try {
    if (action === "GET session") {
      const user = await requireAdmin(req, context);
      return user instanceof Response ? user : json(user);
    }
    if (action === "GET setup") return json({ needsSetup: !(await allUsers()).some((user) => isAdmin(user.roles)), hasCode: hasCode() });

    if (!fromThisSite(req)) return refuse(WRONG_ORIGIN, 403);
    if (action === "DELETE session") {
      await endSession(context);
      return json({ ok: true }, 200, endedCookie);
    }
    const input = (await req.json().catch(() => null)) as Input | null;
    if (!input || typeof input !== "object") return refuse("The form could not be read. Please try again.", 400);
    if (action === "POST session") return await logIn(input, context);
    if (action === "POST password") return await sendReset(input, context);
    if (action === "PUT password") return await setNewPassword(input, context);
    if (action === "POST setup") return await setUp(input, context);
    return refuse("Not allowed.", 405);
  } catch (error) {
    console.error(`${action} failed:`, error);
    return refuse("The login service could not be reached. Please try again in a minute.", 503);
  }
};

export const config: Config = {
  path: ["/api/admin/session", "/api/admin/password", "/api/admin/setup"],
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
