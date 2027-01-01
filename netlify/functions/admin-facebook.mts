// Tells the dashboard whether the Facebook Page connection works. It never publishes, and the
// access token is never part of its answer.
import type { Config, Context } from "@netlify/functions";
import { json, refuse, requireAdmin } from "../../site/auth.js";
import { checkFacebook } from "../../site/facebook.js";

export default async (req: Request, context: Context) => {
  const admin = await requireAdmin(req, context);
  if (admin instanceof Response) return admin;
  if (req.method !== "GET") return refuse("Not allowed.", 405);
  try {
    return json(await checkFacebook());
  } catch (error) {
    console.error("The Facebook connection could not be checked:", error instanceof Error ? error.message : "unknown error");
    return refuse("Facebook could not be reached. Please try again in a minute.", 502);
  }
};

export const config: Config = { path: "/api/admin/facebook" };
