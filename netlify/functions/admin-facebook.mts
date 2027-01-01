// Tells the dashboard whether the Facebook Page connection works, and connects the Page with a
// new token. It never publishes, and no token or App Secret is ever part of its answers.
import type { Config, Context } from "@netlify/functions";
import { json, refuse, requireAdmin } from "../../site/auth.js";
import { checkFacebook, connectFacebook, NotConnected } from "../../site/facebook.js";

export default async (req: Request, context: Context) => {
  const admin = await requireAdmin(req, context);
  if (admin instanceof Response) return admin;
  if (req.method !== "GET" && req.method !== "POST") return refuse("Not allowed.", 405);
  try {
    if (req.method === "POST") {
      const input = (await req.json().catch(() => null)) as { token?: unknown } | null;
      const token = typeof input?.token === "string" ? input.token.trim() : "";
      if (!/^\w{20,1000}$/.test(token)) return refuse("That is not a complete access token. Copy all of it and paste it again.", 422);
      await connectFacebook(token);
    }
    return json(await checkFacebook());
  } catch (error) {
    if (error instanceof NotConnected) return refuse(error.message, 422);
    console.error("The Facebook connection could not be checked:", error instanceof Error ? error.message : "unknown error");
    return refuse("Facebook could not be reached. Please try again in a minute.", 502);
  }
};

export const config: Config = { path: "/api/admin/facebook" };
