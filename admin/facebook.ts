import type { FacebookStatus } from "../site/facebook.js";
import { api } from "./api.js";
import { busy, h, messageOf, toast } from "./dom.js";

const EXPLORER = "https://developers.facebook.com/tools/explorer/";

// The token goes straight to the server, which keeps only the Page token made from it.
function connectForm(ready: boolean, done: (status: FacebookStatus) => void) {
  const error = h("p", { class: "form-error", role: "alert" });
  const input = h("input", { id: "facebook-token", type: "password", autocomplete: "off", required: true });
  const button = h("button", { type: "submit", class: "button" }, "Connect the Page");
  return h(
    "details",
    { class: "connect", open: !ready },
    h("summary", {}, ready ? "Replace the connection" : "Connect the Page"),
    h(
      "ol",
      {},
      h("li", {}, "Open the ", h("a", { href: EXPLORER, target: "_blank", rel: "noopener" }, "Graph API Explorer"), " and choose your app under Meta App."),
      h("li", {}, "Under User or Page, choose User Token. Add the permissions pages_manage_posts, pages_read_engagement and pages_show_list."),
      h("li", {}, "Choose Generate Access Token and allow access to the BossmannMedia Page."),
      h("li", {}, "Copy the token and paste it here straight away, because it only works for an hour or two. The website turns it into a Page token without an end date."),
    ),
    h(
      "form",
      {
        onsubmit: (event: Event) => {
          event.preventDefault();
          error.textContent = "";
          void busy(button, "Connecting…", async () => {
            try {
              done(await api<FacebookStatus>("facebook", "POST", { token: input.value.trim() }));
              toast("The Facebook Page is connected.");
            } catch (problem) {
              error.textContent = messageOf(problem);
            }
          });
        },
      },
      h("div", { class: "field" }, h("label", { htmlFor: "facebook-token" }, "User access token"), input),
      error,
      button,
    ),
  );
}

export function facebookPage({ ready, canConnect, page, checks }: FacebookStatus, reload: () => void, update: (status: FacebookStatus) => void) {
  const problems = checks.filter((check) => check.state === "problem").length;
  return h(
    "main",
    { class: "page" },
    h("a", { class: "back-link", href: "#/" }, "Back to articles"),
    h("div", { class: "page-head" }, h("h1", {}, "Facebook Page"), h("button", { type: "button", class: "button", onclick: (event: Event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      button.textContent = "Checking…";
      reload();
    } }, "Check again")),
    h(
      "p",
      { class: "connection" },
      ready ? "The connection is ready. " : `${problems} ${problems === 1 ? "thing needs" : "things need"} fixing before articles can be published to Facebook. `,
      "An article is posted on the Page only when “Also publish to Facebook” is chosen in the editor.",
    ),
    h("ul", { class: "checks" }, ...checks.map((check) => h("li", {}, h("span", { class: `pill ${check.state}` }, check.state === "ok" ? "OK" : "Needs fixing"), h("strong", {}, check.name), h("span", {}, check.detail)))),
    page ? h("p", {}, h("a", { class: "back-link", href: page.link, target: "_blank", rel: "noopener" }, `Open ${page.name} on Facebook`)) : null,
    canConnect ? connectForm(ready, update) : null,
  );
}
