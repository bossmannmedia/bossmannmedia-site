import type { FacebookStatus } from "../site/facebook.js";
import { h } from "./dom.js";

export function facebookPage({ ready, page, checks }: FacebookStatus, reload: () => void) {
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
      "Nothing is published to Facebook yet.",
    ),
    h("ul", { class: "checks" }, ...checks.map((check) => h("li", {}, h("span", { class: `pill ${check.state}` }, check.state === "ok" ? "OK" : "Needs fixing"), h("strong", {}, check.name), h("span", {}, check.detail)))),
    page ? h("p", {}, h("a", { class: "back-link", href: page.link, target: "_blank", rel: "noopener" }, `Open ${page.name} on Facebook`)) : null,
  );
}
