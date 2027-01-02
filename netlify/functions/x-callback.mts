// Where X sends the administrator after they allow or refuse the connection. The address is
// /.netlify/functions/x-callback, and it must match the callback address in the X app, so this
// function has no path of its own. site/x.ts checks that the login was started in this browser
// by an administrator who is still logged in.
import type { Context } from "@netlify/functions";
import { sessionIsActive } from "../../site/auth.js";
import { SITE } from "../../site/config.js";
import { endedLoginCookie, finishLogin, readLoginCookie, type LoginResult } from "../../site/x.js";

export default async (req: Request, context: Context) => {
  if (req.method !== "GET") return new Response("Not allowed.", { status: 405 });
  let result: LoginResult;
  try {
    result = await finishLogin(new URL(req.url).searchParams, readLoginCookie(context.cookies), sessionIsActive);
  } catch (error) {
    console.error("The X login failed:", error instanceof Error ? error.message : "unknown error");
    result = "failed";
  }
  // The address of this page holds X's one-time code, so it is not passed on or kept.
  return new Response(null, { status: 303, headers: { Location: `${SITE}/admin/#/x?${result}`, "Set-Cookie": endedLoginCookie, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
};
