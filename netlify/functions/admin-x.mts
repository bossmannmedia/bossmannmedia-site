// The dashboard's API for the X connection: its status, connecting, disconnecting and the switch
// for automatic posting. It never publishes, and no token or secret is part of its answers.
import type { Config, Context } from "@netlify/functions";
import { json, refuse, requireAdmin, sessionId } from "../../site/auth.js";
import { SITE } from "../../site/config.js";
import { checkX, disconnectX, setAuto, startLogin, XNotConnected, xStatus } from "../../site/x.js";

export default async (req: Request, context: Context) => {
  const admin = await requireAdmin(req, context);
  if (admin instanceof Response) return admin;
  const action = [req.method, context.params.action].filter(Boolean).join(" ");
  try {
    if (action === "GET") return json(await xStatus());
    if (action === "PUT") {
      const input = (await req.json().catch(() => null)) as { auto?: unknown } | null;
      if (typeof input?.auto !== "boolean") return refuse("The setting could not be read.", 422);
      await setAuto(input.auto);
      return json(await xStatus());
    }
    if (action === "DELETE") {
      const cancelled = await disconnectX();
      return json({ ...(await xStatus()), cancelled });
    }
    if (action === "POST check") return json(await checkX());
    if (action === "POST connect") {
      // X comes back to this address, and the cookie of the login only exists where it started.
      if (new URL(req.url).origin !== SITE) return refuse(`Open the newsroom at ${SITE}/admin/ to connect X.`, 409);
      const { url, cookie } = startLogin(sessionId(context));
      return json({ url }, 200, { "Set-Cookie": cookie });
    }
    return refuse("Not allowed.", 405);
  } catch (error) {
    if (error instanceof XNotConnected) return refuse(error.message, 409);
    console.error("The X connection request failed:", error instanceof Error ? error.message : "unknown error");
    return refuse(action === "POST check" ? "X could not be reached. Please try again in a minute." : "Something went wrong on our side. Please try again.", 502);
  }
};

export const config: Config = { path: ["/api/admin/x", "/api/admin/x/:action"] };
