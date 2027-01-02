import type { FacebookStatus } from "../site/facebook.js";
import type { XStatus } from "../site/x.js";
import { api, ApiError, type Listed, type Saved } from "./api.js";
import { ask, h, messageOf, show, toast } from "./dom.js";
import { articleEditor, type EditorPage } from "./editor.js";
import { facebookPage } from "./facebook.js";
import { articleList } from "./list.js";
import { showLogin, showNewPassword, showSetup } from "./login.js";
import { LOGIN_MESSAGE, xPage } from "./x.js";

let editor: EditorPage | null = null;
let currentHash = "";
let email = "";

const header = () =>
  h(
    "header",
    { class: "top" },
    h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark" }, "BM"), h("span", {}, h("strong", {}, "Bossmann", h("span", {}, "Media")), h("small", {}, "NEWSROOM"))),
    h("div", { class: "top-links" }, h("span", { class: "who" }, email), h("a", { href: "#/facebook" }, "Facebook"), h("a", { href: "#/x" }, "X"), h("a", { href: "/", target: "_blank" }, "View website"), h("button", { type: "button", onclick: signOut }, "Log out")),
  );

const mayLeave = async () =>
  !editor?.isDirty() || (await ask({ title: "Leave without saving?", text: "Your latest changes to this article have not been saved.", confirm: "Leave without saving", danger: true })) !== null;

async function signOut() {
  if (!(await mayLeave())) return;
  try {
    await api("session", "DELETE");
  } catch (error) {
    return toast(`You are still logged in. ${messageOf(error)}`, "bad");
  }
  closeEditor();
  history.replaceState(null, "", "/admin/");
  showLogin(enter, "You are logged out.");
}

function closeEditor() {
  editor?.destroy();
  editor = null;
}

async function route() {
  if (location.hash === currentHash && editor) return;
  if (!(await mayLeave())) {
    history.replaceState(null, "", currentHash || "#/");
    return;
  }
  closeEditor();
  currentHash = location.hash;
  const wanted = currentHash;
  try {
    if (wanted === "#/facebook") {
      const status = await api<FacebookStatus>("facebook");
      const showStatus = (latest: FacebookStatus) => {
        if (wanted === location.hash) show(header(), facebookPage(latest, () => void route(), showStatus));
      };
      showStatus(status);
      return;
    }
    // After a login at X, its result follows the question mark: #/x?connected
    const [, xPath, xResult] = /^(#\/x)(?:\?(\w+))?$/.exec(wanted) ?? [];
    if (xPath) {
      if (xResult) {
        currentHash = xPath;
        history.replaceState(null, "", xPath);
      }
      const showStatus = (latest: XStatus) => {
        if (location.hash === xPath) show(header(), xPage(latest, showStatus));
      };
      showStatus(await api<XStatus>("x"));
      const message = LOGIN_MESSAGE[xResult ?? ""];
      if (message) toast(message, xResult === "connected" ? "good" : "bad");
      return;
    }
    const articles = await api<Listed[]>("articles");
    const id = /^#\/edit\/(\d+)$/.exec(wanted)?.[1];
    if (id || wanted === "#/new") {
      const [loaded, x] = await Promise.all([
        id ? api<Saved>(`articles/${id}`) : null,
        // Without an answer, nothing is chosen for X, and the article can still be edited.
        api<XStatus>("x").catch(() => null),
      ]);
      if (wanted !== location.hash) return;
      const authors = [...new Set(articles.map((article) => article.author).filter(Boolean))];
      editor = articleEditor(loaded, authors, x, (saved) => {
        // The new article now has its own address, so reloading the page reopens it.
        currentHash = `#/edit/${saved.id}`;
        history.replaceState(null, "", currentHash);
      });
      show(header(), editor.element);
    } else {
      if (wanted !== location.hash) return;
      show(header(), articleList(articles, () => void route()));
    }
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return showLogin(enter, messageOf(error));
    if (error instanceof ApiError && error.status === 404) {
      toast(messageOf(error), "bad");
      location.hash = "#/";
      return;
    }
    show(header(), h("main", { class: "page" }, h("h1", {}, "The newsroom could not load"), h("p", {}, messageOf(error)), h("button", { class: "button", type: "button", onclick: () => void route() }, "Try again")));
  }
}

async function enter(account: string) {
  email = account;
  await route();
}

addEventListener("hashchange", () => {
  // The login screens have no header, and moving between them should not load articles.
  if (document.querySelector(".top")) void route();
});
addEventListener("beforeunload", (event) => {
  if (editor?.isDirty()) event.preventDefault();
});

async function start() {
  // Links in password reset and invitation emails end in #recovery_token=… or #invite_token=…
  const link = /^#(recovery|invite)_token=([^&]+)/.exec(location.hash);
  if (link) {
    // Cleared straight away so the one-time token does not stay in the browser's history.
    history.replaceState(null, "", "/admin/");
    return showNewPassword(enter, decodeURIComponent(link[2]!), link[1] as "recovery" | "invite");
  }
  try {
    return await enter((await api<{ email: string }>("session")).email);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) return showLogin(enter, messageOf(error));
  }
  const setup = await api<{ needsSetup: boolean }>("setup").catch(() => null);
  if (setup?.needsSetup) showSetup(enter);
  else showLogin(enter);
}
void start();
