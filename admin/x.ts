import type { LoginResult, XStatus } from "../site/x.js";
import { api } from "./api.js";
import { ask, busy, h, messageOf, toast } from "./dom.js";
import { formatTime } from "./list.js";

// Shown after coming back from X.
export const LOGIN_MESSAGE: Record<string, string | undefined> = {
  connected: "The X account is connected.",
  cancelled: "The connection was cancelled on X. Nothing was changed.",
  expired: "That login took too long or was started in another browser. Please try again.",
  credentials: "X did not accept X_CLIENT_ID with X_CLIENT_SECRET. Check both, then deploy again.",
  permissions: "X did not give every permission that is needed. Check that the X app may read and write, then try again.",
  failed: "X did not complete the connection. Please try again in a minute.",
} satisfies Record<LoginResult, string>;

const setupSteps = ({ missing, callback }: XStatus) =>
  h(
    "details",
    { class: "connect", open: missing.length > 0 },
    h("summary", {}, "Set up the X app"),
    h(
      "ol",
      {},
      h("li", {}, "Open the ", h("a", { href: "https://console.x.com", target: "_blank", rel: "noopener" }, "X Developer Console"), ", create an app and add credits. X charges for each post."),
      h("li", {}, "In the app's user authentication settings, choose Read and write, and Web App as the type of app."),
      h("li", {}, "Enter this callback address exactly: ", h("code", {}, callback)),
      h("li", {}, "Save the OAuth 2.0 Client ID and Client Secret in Netlify as X_CLIENT_ID and X_CLIENT_SECRET, then deploy again. The API key and API secret are different values and do not work here."),
    ),
  );

export function xPage(status: XStatus, update: (status: XStatus) => void) {
  const { missing, live, connected, username, connectedAt, problem, auto } = status;
  const action = (label: string, doing: string, className: string, run: () => Promise<void>) => {
    const button: HTMLButtonElement = h("button", { type: "button", class: `button ${className}`, onclick: () => void busy(button, doing, () => run().catch((error) => toast(messageOf(error), "bad"))) }, label);
    return button;
  };

  const connect = async () => {
    const { url } = await api<{ url: string }>("x/connect", "POST", {});
    location.assign(url);
  };
  const check = async () => {
    const latest = await api<XStatus>("x/check", "POST", {});
    update(latest);
    if (!latest.problem) toast("The connection works.");
  };
  const disconnect = async () => {
    if (!(await ask({ title: "Disconnect X?", text: "Articles are no longer posted on X until an account is connected again. Posts that are already on X stay there.", confirm: "Disconnect", danger: true }))) return;
    const latest = await api<XStatus & { cancelled: boolean }>("x", "DELETE");
    update(latest);
    if (latest.cancelled) toast("X is disconnected.");
    else toast("X is disconnected here, but X did not confirm it. Remove the app under Connected apps in the X account's settings too.", "bad");
  };

  const working = connected && !problem;
  const canConnect = live && !missing.length;
  const box = h("input", {
    type: "checkbox",
    checked: auto,
    onchange: async () => {
      box.disabled = true;
      try {
        await api<XStatus>("x", "PUT", { auto: box.checked });
        toast(box.checked ? "New articles are posted on X automatically." : "New articles are no longer posted on X automatically.");
      } catch (error) {
        box.checked = !box.checked;
        toast(messageOf(error), "bad");
      }
      box.disabled = false;
    },
  });

  return h(
    "main",
    { class: "page" },
    h("a", { class: "back-link", href: "#/" }, "Back to articles"),
    h("div", { class: "page-head" }, h("h1", {}, "X (Twitter)")),
    h(
      "p",
      { class: "connection" },
      h("span", { class: `pill ${working ? "ok" : "problem"}` }, working ? "Connected" : connected ? "Needs fixing" : "Not connected"),
      " ",
      connected ? `Articles go to @${username}, connected on ${formatTime(connectedAt!)}. ` : "",
      problem ? `${problem} ` : "",
      missing.length ? `Missing in this project's environment variables: ${missing.join(" and ")}. ` : "",
      live ? "" : "This is a preview of the website. It never posts on X, and the account can only be connected from bossmannmedia.org.",
    ),
    h(
      "div",
      { class: "x-actions" },
      canConnect ? action(connected ? "Connect again" : "Connect X account", "Opening X…", working ? "plain" : "", connect) : null,
      connected && canConnect ? action("Check connection", "Checking…", "plain", check) : null,
      connected ? action("Disconnect", "Disconnecting…", "plain delete", disconnect) : null,
    ),
    h("label", { class: "check x-auto" }, box, h("span", {}, h("strong", {}, "Automatically publish new articles to X"), h("small", {}, "“Also publish to X” is then already chosen for new articles and drafts. You can still change it for each one. Switching this off does not stop articles that are already scheduled with it."))),
    setupSteps(status),
  );
}
